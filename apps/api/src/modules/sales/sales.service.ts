import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PaymentStatus } from '../../domain/ecommerce/entities';
import { REVENUE_PAYMENT_STATUSES } from '../../domain/ecommerce/metrics';
import { round2 } from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { CommissionEngineService } from '../commissions/commission-engine.service';
import { PlatformWriter } from '../integrations/platform-writer.service';
import {
  orderDetailSelect,
  toOrderDetail,
} from '../orders/orders.service';
import type { OrderDetail } from '../orders/orders.schemas';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  CreateManualSaleBody,
  ManualSaleItem,
  UpdateManualSaleBody,
} from './sales.schemas';

/**
 * Sales the platform never saw.
 *
 * The owner closes deals in Instagram DMs and on WhatsApp. Those are real
 * sales: they take real stock off the shelf, they earn a partner a real
 * commission and they carry a real payment fee. Registering them here has to
 * do all of that, or the dashboard shows a smaller store than the one that
 * exists.
 *
 * Two invariants run through everything below:
 *
 * 1. NOTHING IS HALF-WRITTEN. The order, its items, its coupon link and every
 *    stock movement commit together or not at all. An operator who gets a 422
 *    knows nothing happened.
 * 2. TOTALS ARE OURS. The client sends items; the server prices them. A total
 *    that arrived over the wire is a number nobody can audit.
 *
 * A MANUAL order is also the only kind this module will touch. PLATFORM rows
 * belong to the sync, and letting a hand edit win over the next pull would give
 * the same order two owners.
 */

/** Interactive transactions default to 5s; a hand-typed sale is small but the
 *  stock updates are one round trip each, so the window is widened a little. */
const TRANSACTION_OPTIONS = { timeout: 15_000, maxWait: 10_000 } as const;

const VARIANT_SELECT = {
  id: true,
  externalId: true,
  name: true,
  sku: true,
  price: true,
  stock: true,
  stockManaged: true,
  product: {
    select: { id: true, externalId: true, name: true, imageUrl: true },
  },
} satisfies Prisma.ProductVariantSelect;

type SaleVariant = Prisma.ProductVariantGetPayload<{ select: typeof VARIANT_SELECT }>;

/** One priced line, already carrying the history it must keep forever. */
/** A consumed variant, as the row reads AFTER the decrement committed. */
interface ShelfRow {
  id: string;
  externalId: string;
  stock: number | null;
  product: { externalId: string };
}

interface SaleLine {
  variant: SaleVariant;
  quantity: number;
  unitPrice: number;
  total: number;
}

interface SaleContact {
  customerId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
}

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly commissionEngine: CommissionEngineService,
    private readonly platform: PlatformWriter,
  ) {}

  // --- Create ---------------------------------------------------------------

  async create(body: CreateManualSaleBody): Promise<OrderDetail> {
    const store = await this.storeScope.resolve(body.storeId);

    const lines = await this.priceLines(store.id, body.items);
    const subtotal = round2(lines.reduce((sum, line) => sum + line.total, 0));

    if (body.discount > subtotal) {
      throw new UnprocessableEntityException(
        `O desconto (${brl(body.discount)}) não pode ser maior que o subtotal da venda (${brl(subtotal)}).`,
      );
    }

    const total = round2(subtotal - body.discount + body.shipping);
    const placedAt = body.placedAt ?? new Date();

    // Consumption is per VARIANT, not per line: the same variant listed twice
    // takes twice the stock, and checking each line on its own would let a
    // second line pass a check the first one already spent.
    const consumption = body.isOnDemand ? new Map<string, number>() : consumedStock(lines);
    this.assertStockAvailable(lines, consumption);

    const coupon = body.couponCode
      ? await this.resolveCoupon(store.id, body.couponCode)
      : null;

    const { orderId, shelf } = await this.prisma.$transaction(async (tx) => {
      // Serialises number allocation for this store: `number` continues the
      // sequence the operator already reads on the storefront, and two sales
      // typed in at the same moment must not both claim the same one.
      await tx.$executeRaw`SELECT id FROM stores WHERE id = ${store.id} FOR UPDATE`;

      const contact = await this.resolveContact(tx, store.id, body);
      const { _max } = await tx.order.aggregate({
        where: { storeId: store.id },
        _max: { number: true },
      });

      const order = await tx.order.create({
        data: {
          storeId: store.id,
          // Placeholder: the real one is `manual-<cuid>`, and the cuid is the
          // row's own id, which only exists once the insert has happened.
          externalId: `manual-pending-${randomUUID()}`,
          number: (_max.number ?? 0) + 1,
          customerId: contact.customerId,
          contactName: contact.name,
          contactEmail: contact.email,
          contactPhone: contact.phone,
          status: 'OPEN',
          paymentStatus: body.paymentStatus,
          fulfillmentStatus: body.fulfillmentStatus,
          subtotal,
          discount: body.discount,
          shipping: body.shipping,
          tax: 0,
          total,
          currency: store.currency,
          // The whole discount of a manual sale is the coupon's when one was
          // used: there is no other discount source to split it with.
          discountCoupon: coupon ? body.discount : 0,
          discountGateway: 0,
          gateway: body.gateway,
          paymentMethodKind: body.paymentMethodKind,
          cardBrand: body.cardBrand,
          installments: body.installments,
          feeOverride: body.feeOverride,
          source: 'MANUAL',
          channel: body.channel,
          isOnDemand: body.isOnDemand,
          notes: body.notes,
          placedAt,
          paidAt: paidAtFor(body.paymentStatus, placedAt, null),
        },
        select: { id: true },
      });

      await tx.order.update({
        where: { id: order.id },
        data: { externalId: `manual-${order.id}` },
      });

      await tx.orderItem.createMany({
        data: lines.map((line) => ({
          orderId: order.id,
          externalId: null,
          productId: line.variant.product.id,
          variantId: line.variant.id,
          externalProductId: line.variant.product.externalId,
          externalVariantId: line.variant.externalId,
          // Denormalised at write time, exactly like the sync does it: the sale
          // is history and must not change when the catalog does.
          name: line.variant.product.name,
          variantName: line.variant.name,
          sku: line.variant.sku,
          imageUrl: line.variant.product.imageUrl,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
          total: line.total,
        })),
      });

      if (coupon) {
        await tx.orderCoupon.create({
          data: {
            orderId: order.id,
            // A soft link, like the sync's: a code we have never seen still
            // gets recorded, and the commission engine backfills the link if
            // the coupon is registered later.
            couponId: coupon.id,
            code: coupon.code,
            discountAmount: body.discount,
          },
        });
      }

      await this.consumeStock(tx, store.id, consumption, lines);

      // Read back INSIDE the transaction. The decrement above guards with
      // `stock >= quantity` against whatever the row actually held, which can
      // be lower than the number we priced with — so only the post-UPDATE row
      // knows what the storefront must be told.
      const shelf =
        consumption.size === 0
          ? []
          : await tx.productVariant.findMany({
              where: {
                id: { in: [...consumption.keys()] },
                product: { storeId: store.id },
              },
              select: {
                id: true,
                externalId: true,
                stock: true,
                product: { select: { externalId: true } },
              },
            });

      return { orderId: order.id, shelf };
    }, TRANSACTION_OPTIONS);

    if (coupon) {
      // Credits the partner. Derived state, so it is rebuilt rather than
      // written by hand — the engine owns every number in the ledger.
      await this.commissionEngine.recalculateForOrder(orderId);
    }

    const warning = await this.pushShelf(store.id, shelf, consumption, lines);

    this.logger.log(
      `Venda manual registrada (${body.channel}, ${lines.length} item(ns), ${brl(total)}).`,
    );

    return { ...(await this.detail(orderId, store.id)), warning };
  }

  /**
   * Tells the storefront what the shelf now holds.
   *
   * Without this a counter sale is a lie with a delay on it: the storefront
   * keeps offering pieces already in someone's bag, and the next sync
   * overwrites our number with the platform's, so the decrement disappears
   * without an error anywhere.
   *
   * Deliberately AFTER the transaction, and deliberately not fatal. The sale
   * happened at the counter — refusing it because the platform was unreachable
   * would lose money that was really taken. A refusal leaves the sale standing,
   * comes back as a sentence naming the pieces, and stays in `platform_writes`
   * as a REJECTED row.
   *
   * The number sent is ABSOLUTE, never a delta, so a retry cannot subtract
   * twice.
   */
  private async pushShelf(
    storeId: string,
    shelf: ShelfRow[],
    consumption: Map<string, number>,
    lines: SaleLine[],
  ): Promise<string | undefined> {
    if (shelf.length === 0) return undefined;

    const byVariant = new Map(lines.map((line) => [line.variant.id, line.variant]));
    const failed: string[] = [];

    for (const row of shelf) {
      // An untracked variant has no number the storefront would accept.
      if (row.stock === null) continue;

      try {
        await this.platform.pushVariant(
          storeId,
          row.product.externalId,
          row.externalId,
          { stock: row.stock },
          { previousValues: { stock: row.stock + (consumption.get(row.id) ?? 0) } },
        );
      } catch {
        const variant = byVariant.get(row.id);
        failed.push(variant ? variantLabel(variant) : row.externalId);
      }
    }

    if (failed.length === 0) return undefined;

    return (
      `A venda foi registrada, mas a baixa de estoque não chegou à loja em: ${failed.join('; ')}. ` +
      'Ajuste o estoque na plataforma ou sincronize.'
    );
  }

  // --- Update ---------------------------------------------------------------

  async update(
    id: string,
    body: UpdateManualSaleBody,
    storeId?: string,
  ): Promise<OrderDetail> {
    const scopedStoreId = await this.storeScope.requireId(storeId);
    const order = await this.requireManualOrder(id, scopedStoreId);

    const subtotal = Number(order.subtotal);
    const discount = body.discount ?? Number(order.discount);
    const shipping = body.shipping ?? Number(order.shipping);

    if (discount > subtotal) {
      throw new UnprocessableEntityException(
        `O desconto (${brl(discount)}) não pode ser maior que o subtotal da venda (${brl(subtotal)}).`,
      );
    }

    const placedAt = body.placedAt ?? order.placedAt;
    const paymentStatus = body.paymentStatus ?? order.paymentStatus;

    const data: Prisma.OrderUncheckedUpdateInput = {};

    if (body.placedAt !== undefined) data.placedAt = placedAt;
    if (body.channel !== undefined) data.channel = body.channel;
    if (body.paymentStatus !== undefined) data.paymentStatus = body.paymentStatus;
    if (body.fulfillmentStatus !== undefined) {
      data.fulfillmentStatus = body.fulfillmentStatus;
    }
    if (body.paymentMethodKind !== undefined) {
      data.paymentMethodKind = body.paymentMethodKind;
    }
    if (body.cardBrand !== undefined) data.cardBrand = body.cardBrand;
    if (body.installments !== undefined) data.installments = body.installments;
    if (body.gateway !== undefined) data.gateway = body.gateway;
    if (body.feeOverride !== undefined) data.feeOverride = body.feeOverride;
    if (body.notes !== undefined) data.notes = body.notes;

    // Money is recomputed rather than patched: the total is a function of the
    // items, the discount and the freight, and it must stay one.
    if (body.discount !== undefined || body.shipping !== undefined) {
      data.discount = discount;
      data.shipping = shipping;
      data.total = round2(subtotal - discount + shipping);
    }

    // `paidAt` is derived from the payment state, so it moves with it — an
    // order that stops being paid must not keep the day it was paid.
    if (body.paymentStatus !== undefined || body.placedAt !== undefined) {
      data.paidAt = paidAtFor(paymentStatus, placedAt, order.paidAt);
    }

    // Same rule as at creation: with a single coupon there is nothing to split
    // the discount with, so the coupon's share follows the new discount. The
    // commission is paid on it, which is why it cannot be left stale.
    const singleCoupon =
      body.discount !== undefined && order.coupons.length === 1
        ? order.coupons[0]
        : null;
    if (singleCoupon) data.discountCoupon = discount;

    await this.prisma.$transaction(async (tx) => {
      await tx.order.update({ where: { id: order.id }, data });
      if (singleCoupon) {
        await tx.orderCoupon.update({
          where: { id: singleCoupon.id },
          data: { discountAmount: discount },
        });
      }
    }, TRANSACTION_OPTIONS);

    // Payment state decides whether the order earns anything at all, and the
    // discount decides how much; both just moved.
    await this.commissionEngine.recalculateForOrder(order.id);

    return this.detail(order.id, scopedStoreId);
  }

  // --- Delete ---------------------------------------------------------------

  async remove(id: string, storeId?: string): Promise<void> {
    const scopedStoreId = await this.storeScope.requireId(storeId);
    const order = await this.requireManualOrder(id, scopedStoreId);

    await this.prisma.$transaction(async (tx) => {
      if (!order.isOnDemand) {
        await this.restoreStock(tx, scopedStoreId, order.items);
      }

      // Items, coupon links, commission entries and adjustments all cascade
      // from the order row — see the relations in schema.prisma.
      await tx.order.delete({ where: { id: order.id } });
    }, TRANSACTION_OPTIONS);

    this.logger.log(`Venda manual ${order.number} excluída.`);
  }

  // --- Internals ------------------------------------------------------------

  private detail(orderId: string, storeId: string): Promise<OrderDetail> {
    return this.prisma.order
      .findFirst({ where: { id: orderId, storeId }, select: orderDetailSelect })
      .then((order) => {
        if (!order) throw new NotFoundException('Venda não encontrada.');
        return toOrderDetail(order);
      });
  }

  /**
   * Loads the order and refuses anything that is not ours to edit.
   *
   * A PLATFORM order is owned by the sync: editing it here would be undone by
   * the next pull, so it is a 409 rather than a silent write that vanishes.
   */
  private async requireManualOrder(id: string, storeId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, storeId },
      select: {
        id: true,
        number: true,
        source: true,
        isOnDemand: true,
        subtotal: true,
        discount: true,
        shipping: true,
        placedAt: true,
        paidAt: true,
        paymentStatus: true,
        coupons: { select: { id: true } },
        items: { select: { variantId: true, quantity: true } },
      },
    });
    if (!order) throw new NotFoundException('Venda não encontrada.');

    if (order.source !== 'MANUAL') {
      throw new ConflictException(
        'Este pedido veio da plataforma e é mantido pela sincronização. Altere-o na loja de origem.',
      );
    }

    return order;
  }

  /**
   * Turns the requested items into priced lines.
   *
   * Every variant has to belong to the resolved store — an id from another
   * store is not a missing line, it is a rejected request.
   */
  private async priceLines(
    storeId: string,
    items: ManualSaleItem[],
  ): Promise<SaleLine[]> {
    const ids = [...new Set(items.map((item) => item.variantId))];

    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: ids }, product: { storeId } },
      select: VARIANT_SELECT,
    });

    if (variants.length !== ids.length) {
      throw new BadRequestException(
        'Uma ou mais variações não pertencem a esta loja.',
      );
    }

    const byId = new Map(variants.map((variant) => [variant.id, variant]));

    return items.map((item) => {
      const variant = byId.get(item.variantId)!;
      // The current price is only a DEFAULT: an Instagram sale is exactly where
      // a price gets negotiated, and the sale records what was charged.
      const unitPrice = item.unitPrice ?? round2(Number(variant.price));

      return {
        variant,
        quantity: item.quantity,
        unitPrice,
        total: round2(unitPrice * item.quantity),
      };
    });
  }

  /**
   * Refuses the whole sale when any line would take a variant below zero.
   *
   * A DB CHECK constraint guarantees stock >= 0, but letting it fire would give
   * the operator a database error instead of the one thing they need to know:
   * which variant is short, and how many are actually there. Clamping silently
   * would be worse still — the shelf would disagree with the screen.
   */
  private assertStockAvailable(
    lines: SaleLine[],
    consumption: Map<string, number>,
  ): void {
    if (consumption.size === 0) return;

    const byVariant = new Map(lines.map((line) => [line.variant.id, line.variant]));
    const shortages: string[] = [];

    for (const [variantId, requested] of consumption) {
      const variant = byVariant.get(variantId);
      if (!variant || variant.stock === null) continue;
      if (variant.stock >= requested) continue;

      shortages.push(
        `${variantLabel(variant)}: ${variant.stock} disponível(is), ${requested} solicitada(s)`,
      );
    }

    if (shortages.length > 0) {
      throw new UnprocessableEntityException(
        `Estoque insuficiente — ${shortages.join('; ')}.`,
      );
    }
  }

  /**
   * Takes the units off the shelf.
   *
   * The `stock >= quantity` guard lives in the WHERE clause so the read and the
   * write are the same statement: between the check above and this update the
   * sync could have pulled a lower number, and a conditional update turns that
   * race into a clean 422 instead of a constraint violation.
   */
  private async consumeStock(
    tx: Prisma.TransactionClient,
    storeId: string,
    consumption: Map<string, number>,
    lines: SaleLine[],
  ): Promise<void> {
    if (consumption.size === 0) return;

    const byVariant = new Map(lines.map((line) => [line.variant.id, line.variant]));

    for (const [variantId, quantity] of consumption) {
      // `product: { storeId }` is redundant today — the lines were priced with
      // the store's scope already — but its absence was the only asymmetry with
      // `restoreStock`, and an unscoped write is a step in the dark waiting for
      // someone to reorder the calls above it.
      const { count } = await tx.productVariant.updateMany({
        where: {
          id: variantId,
          product: { storeId },
          stockManaged: true,
          stock: { gte: quantity },
        },
        data: { stock: { decrement: quantity } },
      });

      if (count !== 1) {
        const variant = byVariant.get(variantId);
        throw new UnprocessableEntityException(
          `Estoque insuficiente — ${variant ? variantLabel(variant) : 'variação'}: ` +
            `${quantity} unidade(s) não estão mais disponíveis.`,
        );
      }
    }
  }

  /** Puts back exactly what the sale took, and only what it took. */
  private async restoreStock(
    tx: Prisma.TransactionClient,
    storeId: string,
    items: { variantId: string | null; quantity: number }[],
  ): Promise<void> {
    const totals = new Map<string, number>();
    for (const item of items) {
      if (!item.variantId) continue;
      totals.set(item.variantId, (totals.get(item.variantId) ?? 0) + item.quantity);
    }

    for (const [variantId, quantity] of totals) {
      // A variant that stopped tracking stock (or was deleted from the catalog)
      // has nothing to give back to — `updateMany` matches nothing and moves on.
      await tx.productVariant.updateMany({
        where: {
          id: variantId,
          product: { storeId },
          stockManaged: true,
          stock: { not: null },
        },
        data: { stock: { increment: quantity } },
      });
    }
  }

  /**
   * Finds the store's coupon for a typed code, case-insensitively.
   *
   * An unknown code is still recorded rather than rejected: the operator may be
   * honouring an influencer's code that has not been registered yet, and
   * `recalculateForCoupon()` links those redemptions the moment it is.
   */
  private async resolveCoupon(
    storeId: string,
    code: string,
  ): Promise<{ id: string | null; code: string }> {
    const coupon = await this.prisma.coupon.findFirst({
      where: { storeId, code: { equals: code, mode: 'insensitive' } },
      select: { id: true, code: true },
    });

    if (!coupon) {
      this.logger.warn(
        `Cupom "${code}" não está cadastrado nesta loja; a venda registra o código sem vínculo.`,
      );
      return { id: null, code };
    }

    // Stored exactly as the store spells it, so the ledger and the coupon
    // screen agree on the code even when the operator typed it in lowercase.
    return { id: coupon.id, code: coupon.code };
  }

  /**
   * Resolves who bought.
   *
   * An existing customer is reused by id; a typed-in one is matched on e-mail
   * and then on phone before a new row is created, so registering three sales
   * for the same person does not leave three customers behind.
   */
  private async resolveContact(
    tx: Prisma.TransactionClient,
    storeId: string,
    body: CreateManualSaleBody,
  ): Promise<SaleContact> {
    if (body.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: body.customerId, storeId },
        select: { id: true, name: true, email: true, phone: true },
      });
      if (!customer) throw new NotFoundException('Cliente não encontrado.');

      return {
        customerId: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      };
    }

    const input = body.customer;
    // A counter sale has no customer at all, and inventing one would pollute
    // every customer metric on the dashboard.
    if (!input) return { customerId: null, name: null, email: null, phone: null };

    const existing = await this.findExistingCustomer(tx, storeId, input);
    if (existing) {
      return {
        customerId: existing.id,
        name: existing.name,
        email: existing.email ?? input.email,
        phone: existing.phone ?? input.phone,
      };
    }

    const created = await tx.customer.create({
      data: {
        storeId,
        externalId: `manual-pending-${randomUUID()}`,
        name: input.name,
        email: input.email,
        phone: input.phone,
      },
      select: { id: true },
    });
    await tx.customer.update({
      where: { id: created.id },
      data: { externalId: `manual-${created.id}` },
    });

    return {
      customerId: created.id,
      name: input.name,
      email: input.email,
      phone: input.phone,
    };
  }

  private async findExistingCustomer(
    tx: Prisma.TransactionClient,
    storeId: string,
    input: { email: string | null; phone: string | null },
  ) {
    if (input.email) {
      const byEmail = await tx.customer.findFirst({
        where: { storeId, email: { equals: input.email, mode: 'insensitive' } },
        select: { id: true, name: true, email: true, phone: true },
      });
      if (byEmail) return byEmail;
    }

    if (input.phone) {
      return tx.customer.findFirst({
        where: { storeId, phone: input.phone },
        select: { id: true, name: true, email: true, phone: true },
      });
    }

    return null;
  }
}

// --- Pure helpers ----------------------------------------------------------

/** Units to take off the shelf, per variant, across every line of the sale. */
function consumedStock(lines: SaleLine[]): Map<string, number> {
  const totals = new Map<string, number>();

  for (const line of lines) {
    // A variant the platform does not track has no number to move, and moving
    // one that is null would invent stock the store never counted.
    if (!line.variant.stockManaged || line.variant.stock === null) continue;
    totals.set(
      line.variant.id,
      (totals.get(line.variant.id) ?? 0) + line.quantity,
    );
  }

  return totals;
}

/**
 * When the money actually landed. Uses the same status list every revenue
 * metric uses, so "paid" means one thing across the whole system.
 */
function paidAtFor(
  paymentStatus: PaymentStatus,
  placedAt: Date,
  current: Date | null,
): Date | null {
  if (!REVENUE_PAYMENT_STATUSES.includes(paymentStatus)) return null;
  return current ?? placedAt;
}

function variantLabel(variant: SaleVariant): string {
  const named = variant.name
    ? `${variant.product.name} — ${variant.name}`
    : variant.product.name;
  return variant.sku ? `${named} (SKU ${variant.sku})` : named;
}

/** Only ever used inside error messages and logs, never in a response body. */
function brl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
