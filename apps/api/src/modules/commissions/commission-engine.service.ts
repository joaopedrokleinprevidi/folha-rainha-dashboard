import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CommissionStatus } from '@prisma/client';
import { isRevenueOrder } from '../../domain/ecommerce/metrics';
import { computeCommission } from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { resolveTimezone } from '../analytics/date-range';

/**
 * The commission ledger.
 *
 * CommissionEntry is a DERIVED table: one row per (order, coupon), rebuilt from
 * the order and the coupon it used. That is what makes it safe to re-run after
 * every sync and after every operator edit — the ledger converges on the same
 * numbers no matter how many times it runs.
 *
 * Three rules make it an auditable trail rather than a cache:
 *
 * 1. A PAID entry is never touched again. It was settled with the partner and
 *    is history now, even if the order is later refunded.
 * 2. An order that stops being a revenue order (cancelled, refunded) CANCELS
 *    its entries instead of dropping them, so the operator can still see what
 *    was owed and why it went away.
 * 3. An entry is only deleted when it should never have existed: the coupon no
 *    longer names a partner, no longer pays a rate, or is no longer on the
 *    order at all.
 *
 * Nothing here knows which platform the store runs on, and it must stay that
 * way — commissions are ours, no storefront API models them.
 */

/** Orders (and their coupon lines) loaded per round-trip. */
const ORDER_BATCH_SIZE = 200;

const ORDER_SELECT = {
  id: true,
  storeId: true,
  status: true,
  paymentStatus: true,
  subtotal: true,
  discount: true,
  discountCoupon: true,
  placedAt: true,
  store: { select: { timezone: true } },
  coupons: {
    select: {
      code: true,
      discountAmount: true,
      coupon: {
        select: {
          id: true,
          partnerId: true,
          commissionBasis: true,
          commissionPercent: true,
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;

const ENTRY_SELECT = {
  id: true,
  orderId: true,
  couponId: true,
  partnerId: true,
  basis: true,
  basisAmount: true,
  ratePercent: true,
  amount: true,
  status: true,
  period: true,
} satisfies Prisma.CommissionEntrySelect;

type LedgerOrder = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;
type LedgerEntry = Prisma.CommissionEntryGetPayload<{ select: typeof ENTRY_SELECT }>;
type LedgerOrderCoupon = LedgerOrder['coupons'][number];

export interface RecalculationTally {
  created: number;
  updated: number;
  /**
   * Entries that stopped counting: cancelled because the order is no longer
   * revenue, or removed because the coupon no longer pays a partner.
   */
  cancelled: number;
}

export interface RecalculateStoreOptions {
  /**
   * Only orders touched at or after this instant. Given the sync watermark so
   * an incremental pull does not walk the store's whole history.
   */
  since?: Date | null;
}

/** Every write one batch needs, so a batch costs a fixed number of queries. */
interface LedgerPlan {
  creates: Prisma.CommissionEntryCreateManyInput[];
  updates: Array<{ id: string; data: Prisma.CommissionEntryUncheckedUpdateInput }>;
  cancelIds: string[];
  deleteIds: string[];
}

@Injectable()
export class CommissionEngineService {
  private readonly logger = new Logger(CommissionEngineService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Rebuilds the ledger for a single order. */
  async recalculateForOrder(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: ORDER_SELECT,
    });
    if (!order) return;

    await this.processOrders([order]);
  }

  /**
   * Rebuilds the ledger for a whole store. Run after a sync and after an
   * operator edits a coupon's commission.
   */
  async recalculateForStore(
    storeId: string,
    options: RecalculateStoreOptions = {},
  ): Promise<RecalculationTally> {
    const since = options.since ?? undefined;
    const total = emptyTally();
    let cursor: string | undefined;

    // Keyset pagination on the primary key: the ledger writes never touch
    // `orders`, so the window cannot shift underneath us mid-walk.
    for (;;) {
      const orders = await this.prisma.order.findMany({
        where: { storeId, ...(since ? { updatedAt: { gte: since } } : {}) },
        select: ORDER_SELECT,
        orderBy: { id: 'asc' },
        take: ORDER_BATCH_SIZE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (orders.length === 0) break;

      addTally(total, await this.processOrders(orders));

      if (orders.length < ORDER_BATCH_SIZE) break;
      cursor = orders[orders.length - 1].id;
    }

    if (total.created || total.updated || total.cancelled) {
      this.logger.log(
        `Commission ledger for store ${storeId}: ${total.created} created, ` +
          `${total.updated} updated, ${total.cancelled} cancelled`,
      );
    }

    return total;
  }

  /**
   * Rebuilds every entry a coupon is responsible for. Run when the operator
   * changes its partner, its basis or its rate.
   *
   * @returns how many ledger entries were written (created, updated, cancelled
   *   or removed).
   */
  async recalculateForCoupon(couponId: string): Promise<number> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { id: couponId },
      select: { id: true, storeId: true, code: true },
    });
    if (!coupon) return 0;

    // A coupon can be created here long after the orders that used it were
    // synced — those OrderCoupon rows carry the code but no link, and without
    // this backfill they would never pay anything.
    await this.prisma.orderCoupon.updateMany({
      where: {
        couponId: null,
        code: { equals: coupon.code, mode: 'insensitive' },
        order: { storeId: coupon.storeId },
      },
      data: { couponId: coupon.id },
    });

    // Entries are consulted as well as links: a coupon dropped from an order
    // still has an entry that has to be cleaned up.
    const [links, entries] = await Promise.all([
      this.prisma.orderCoupon.findMany({
        where: { couponId: coupon.id },
        select: { orderId: true },
      }),
      this.prisma.commissionEntry.findMany({
        where: { couponId: coupon.id },
        select: { orderId: true },
      }),
    ]);

    const orderIds = [
      ...new Set([...links.map((row) => row.orderId), ...entries.map((row) => row.orderId)]),
    ];

    let written = 0;
    for (let index = 0; index < orderIds.length; index += ORDER_BATCH_SIZE) {
      const orders = await this.prisma.order.findMany({
        where: { id: { in: orderIds.slice(index, index + ORDER_BATCH_SIZE) } },
        select: ORDER_SELECT,
      });
      const tally = await this.processOrders(orders);
      written += tally.created + tally.updated + tally.cancelled;
    }

    return written;
  }

  // --- Internals -----------------------------------------------------------

  private async processOrders(orders: LedgerOrder[]): Promise<RecalculationTally> {
    if (orders.length === 0) return emptyTally();

    const entries = await this.prisma.commissionEntry.findMany({
      where: { orderId: { in: orders.map((order) => order.id) } },
      select: ENTRY_SELECT,
    });

    const byOrder = new Map<string, LedgerEntry[]>();
    for (const entry of entries) {
      const bucket = byOrder.get(entry.orderId);
      if (bucket) bucket.push(entry);
      else byOrder.set(entry.orderId, [entry]);
    }

    const plan: LedgerPlan = { creates: [], updates: [], cancelIds: [], deleteIds: [] };
    for (const order of orders) {
      this.planOrder(order, byOrder.get(order.id) ?? [], plan);
    }

    return this.flush(plan);
  }

  private planOrder(order: LedgerOrder, entries: LedgerEntry[], plan: LedgerPlan): void {
    // Rule 2: the trail survives a cancellation, it is not erased by it.
    if (!isRevenueOrder({ status: order.status, paymentStatus: order.paymentStatus })) {
      for (const entry of entries) {
        if (entry.status === 'PAID' || entry.status === 'CANCELLED') continue;
        plan.cancelIds.push(entry.id);
      }
      return;
    }

    const existing = new Map<string, LedgerEntry>();
    for (const entry of entries) existing.set(entry.couponId, entry);

    const period = monthKey(order.placedAt, resolveTimezone(order.store.timezone));
    const subtotal = Number(order.subtotal);
    const discount = Number(order.discount);
    const earning = new Set<string>();

    for (const line of order.coupons) {
      const coupon = line.coupon;
      // No partner, or no rate: this coupon simply does not pay.
      if (!coupon?.partnerId || coupon.commissionPercent === null) continue;
      if (earning.has(coupon.id)) continue;
      earning.add(coupon.id);

      const current = existing.get(coupon.id);
      // Rule 1: a settled payout is history.
      if (current?.status === 'PAID') continue;

      const ratePercent = Number(coupon.commissionPercent);
      const { basisAmount, amount } = computeCommission({
        basis: coupon.commissionBasis,
        ratePercent,
        subtotal,
        discount,
        couponDiscount: couponDiscountOf(line, order),
      });

      if (!current) {
        plan.creates.push({
          storeId: order.storeId,
          orderId: order.id,
          couponId: coupon.id,
          partnerId: coupon.partnerId,
          basis: coupon.commissionBasis,
          basisAmount,
          ratePercent,
          amount,
          period,
        });
        continue;
      }

      // A cancelled entry comes back to life when the order becomes revenue
      // again; an approved one keeps its approval, only its numbers move.
      const status: CommissionStatus =
        current.status === 'CANCELLED' ? 'PENDING' : current.status;

      const unchanged =
        current.partnerId === coupon.partnerId &&
        current.basis === coupon.commissionBasis &&
        current.status === status &&
        current.period === period &&
        Number(current.ratePercent) === ratePercent &&
        Number(current.basisAmount) === basisAmount &&
        Number(current.amount) === amount;
      if (unchanged) continue;

      plan.updates.push({
        id: current.id,
        data: {
          partnerId: coupon.partnerId,
          basis: coupon.commissionBasis,
          basisAmount,
          ratePercent,
          amount,
          period,
          status,
        },
      });
    }

    // Rule 3: whatever is left should never have existed — the coupon lost its
    // partner or its rate, or it is no longer on this order.
    for (const entry of entries) {
      if (entry.status === 'PAID' || earning.has(entry.couponId)) continue;
      plan.deleteIds.push(entry.id);
    }
  }

  private async flush(plan: LedgerPlan): Promise<RecalculationTally> {
    const operations: Prisma.PrismaPromise<unknown>[] = [];

    if (plan.creates.length > 0) {
      // skipDuplicates so a webhook recalculating one order concurrently with a
      // store-wide pass turns a race into a no-op instead of a failed sync.
      operations.push(
        this.prisma.commissionEntry.createMany({
          data: plan.creates,
          skipDuplicates: true,
        }),
      );
    }

    for (const update of plan.updates) {
      operations.push(
        this.prisma.commissionEntry.update({ where: { id: update.id }, data: update.data }),
      );
    }

    if (plan.cancelIds.length > 0) {
      operations.push(
        this.prisma.commissionEntry.updateMany({
          where: { id: { in: plan.cancelIds } },
          data: { status: 'CANCELLED' },
        }),
      );
    }

    if (plan.deleteIds.length > 0) {
      operations.push(
        this.prisma.commissionEntry.deleteMany({ where: { id: { in: plan.deleteIds } } }),
      );
    }

    if (operations.length > 0) await this.prisma.$transaction(operations);

    return {
      created: plan.creates.length,
      updated: plan.updates.length,
      cancelled: plan.cancelIds.length + plan.deleteIds.length,
    };
  }
}

// --- Helpers ---------------------------------------------------------------

function emptyTally(): RecalculationTally {
  return { created: 0, updated: 0, cancelled: 0 };
}

function addTally(total: RecalculationTally, part: RecalculationTally): void {
  total.created += part.created;
  total.updated += part.updated;
  total.cancelled += part.cancelled;
}

/**
 * What this coupon took off this order.
 *
 * Platforms disagree on where that number lives: some put it on the applied
 * coupon, others only on the order. With a single coupon there is no ambiguity
 * about whose discount it is, so we fall back to the order's; with several we
 * refuse to guess rather than pay a partner for someone else's discount.
 */
function couponDiscountOf(line: LedgerOrderCoupon, order: LedgerOrder): number {
  const own = Number(line.discountAmount);
  if (own > 0) return own;
  return order.coupons.length === 1 ? Number(order.discountCoupon) : 0;
}

const monthFormatters = new Map<string, Intl.DateTimeFormat>();

/** The payout bucket, "YYYY-MM" of the order date in the store's timezone. */
function monthKey(at: Date, timezone: string): string {
  let formatter = monthFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
    });
    monthFormatters.set(timezone, formatter);
  }

  const parts = formatter.formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${read('year')}-${read('month')}`;
}
