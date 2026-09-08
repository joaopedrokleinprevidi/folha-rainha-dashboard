import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Store, SyncRun, SyncStatus, SyncTrigger } from '@prisma/client';
import {
  CanonicalCoupon,
  CanonicalCustomer,
  CanonicalOrder,
  CanonicalOrderCoupon,
  CanonicalProduct,
  CanonicalProductVariant,
  CanonicalStore,
} from '../../domain/ecommerce/entities';
import { EcommerceAdapter } from '../../integrations/ecommerce/ecommerce-adapter.interface';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { CommissionEngineService } from '../commissions/commission-engine.service';

/**
 * How SyncService gets hold of a platform client.
 *
 * Declared here — not imported from the integrations module — so that the sync
 * engine has no idea which platforms exist. IntegrationsService implements it
 * and is bound to this token; a second platform is a new `case` over there and
 * zero lines here.
 */
export abstract class AdapterProvider {
  abstract getAdapter(storeId: string): Promise<EcommerceAdapter>;
}

export interface ResourceCounters {
  created: number;
  updated: number;
  failed: number;
}

export type SyncStats = Record<string, ResourceCounters>;

export interface SyncOptions {
  /** Only pull records changed at or after this instant. */
  updatedSince?: Date | null;
  /** Forces a full pull even for triggers that would normally be incremental. */
  full?: boolean;
}

/** Nuvemshop caps per_page at 200; every adapter is expected to honour it. */
const SYNC_PAGE_SIZE = 200;

/** Hard stop so a misbehaving `hasNextPage` can never loop forever. */
const MAX_PAGES = 500;

/** A RUNNING row older than this is assumed dead (crashed process, cold start). */
export const RUNNING_SYNC_TTL_MS = 15 * 60 * 1000;

const MAX_ERROR_LENGTH = 4000;

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterProvider,
    private readonly commissions: CommissionEngineService,
  ) {}

  // --- Public API ----------------------------------------------------------

  /** Runs a full sync to completion and returns the finished SyncRun. */
  async syncStore(
    storeId: string,
    trigger: SyncTrigger,
    options: SyncOptions = {},
  ): Promise<SyncRun> {
    const store = await this.requireStore(storeId);
    const run = await this.createRun(store.id, trigger);
    return this.executeRun(run, store, trigger, options);
  }

  // There is deliberately NO "start it in the background and return the id"
  // variant here any more.
  //
  // It existed, it was what both callers used, and on the deployment target it
  // did nothing: the API runs as serverless functions, so once the response is
  // sent the instance is frozen and a detached promise never finishes. The
  // SyncRun row was created, the work died before its first write, and the row
  // sat at RUNNING forever — no error anywhere, and a dashboard showing seed
  // data that nobody had noticed was seed data.
  //
  // `webhooks.controller.ts` states the same rule for the inbound direction:
  // "work started after the response is not guaranteed to finish". Anything
  // that must actually run belongs inside the request, which is what
  // `syncStore` above does.

  /** Refreshes name/domain/currency from the platform. Cheap, one request. */
  async syncStoreProfile(storeId: string): Promise<void> {
    const adapter = await this.adapters.getAdapter(storeId);
    await this.applyStoreProfile(storeId, await adapter.getStore());
  }

  /**
   * Re-fetches one order and upserts it. Webhooks never trust their payload,
   * they only use it to learn which id changed.
   *
   * @returns false when the order no longer exists upstream.
   */
  async syncOrder(storeId: string, externalOrderId: string): Promise<boolean> {
    const adapter = await this.adapters.getAdapter(storeId);
    const order = await adapter.getOrder(externalOrderId);
    if (!order) return false;

    // An order can arrive for a customer we have never seen (first purchase).
    // Pulling them first keeps Order.customerId populated.
    if (order.externalCustomerId) {
      await this.ensureCustomer(adapter, storeId, order.externalCustomerId);
    }

    await this.upsertOrder(storeId, order, emptyCounters());
    return true;
  }

  /**
   * Re-fetches one product and upserts it.
   *
   * @returns false when the product is gone upstream — it is archived locally
   *   rather than deleted, because past orders still reference it.
   */
  async syncProduct(storeId: string, externalProductId: string): Promise<boolean> {
    const adapter = await this.adapters.getAdapter(storeId);
    const product = await adapter.getProduct(externalProductId);

    if (!product) {
      await this.archiveProduct(storeId, externalProductId);
      return false;
    }

    await this.upsertProduct(storeId, product, emptyCounters());
    return true;
  }

  /** Soft-deletes a product: history keeps its denormalised line items. */
  async archiveProduct(storeId: string, externalProductId: string): Promise<void> {
    await this.prisma.product.updateMany({
      where: { storeId, externalId: externalProductId },
      data: { status: 'ARCHIVED' },
    });
  }

  /** The most recent sync still marked RUNNING, ignoring stale rows. */
  async findRunningSync(storeId: string): Promise<SyncRun | null> {
    return this.prisma.syncRun.findFirst({
      where: {
        storeId,
        status: 'RUNNING',
        startedAt: { gte: new Date(Date.now() - RUNNING_SYNC_TTL_MS) },
      },
      orderBy: { startedAt: 'desc' },
    });
  }

  // --- Run lifecycle -------------------------------------------------------

  private async requireStore(storeId: string): Promise<Store> {
    const store = await this.prisma.store.findUnique({ where: { id: storeId } });
    if (!store) throw new NotFoundException('Loja não encontrada.');
    return store;
  }

  private async createRun(storeId: string, trigger: SyncTrigger): Promise<SyncRun> {
    return this.prisma.syncRun.create({
      data: { storeId, trigger, status: 'RUNNING', resource: 'all' },
    });
  }

  private async executeRun(
    run: SyncRun,
    store: Store,
    trigger: SyncTrigger,
    options: SyncOptions,
  ): Promise<SyncRun> {
    const stats: SyncStats = {};
    const errors: string[] = [];
    let attempted = 0;

    let adapter: EcommerceAdapter;
    try {
      adapter = await this.adapters.getAdapter(store.id);
    } catch (error) {
      this.logger.error(`Sync ${run.id} could not build an adapter: ${describeError(error)}`);
      return this.finishRun(run.id, 'FAILED', stats, describeError(error));
    }

    const updatedSince = this.resolveUpdatedSince(store, trigger, options, adapter);
    this.logger.log(
      `Sync ${run.id} started (store=${store.id}, trigger=${trigger}, ` +
        `mode=${updatedSince ? `incremental since ${updatedSince.toISOString()}` : 'full'})`,
    );

    // Each resource is isolated: a platform outage on one must not cost us the
    // other three. Whatever succeeded before the failure is kept.
    attempted += 1;
    const storeResult = await this.runResource((counters) =>
      this.pullStoreProfile(adapter, store.id, counters),
    );
    stats.store = storeResult.counters;
    if (storeResult.error) errors.push(`store: ${storeResult.error}`);

    attempted += 1;
    const productResult = await this.runResource((counters) =>
      this.pullProducts(adapter, store.id, updatedSince, counters),
    );
    stats.products = productResult.counters;
    if (productResult.error) errors.push(`products: ${productResult.error}`);

    // Customers before orders, so an order can link to a customer row that
    // already exists instead of being written with a null link.
    if (adapter.capabilities.customers) {
      attempted += 1;
      const customerResult = await this.runResource((counters) =>
        this.pullCustomers(adapter, store.id, updatedSince, counters),
      );
      stats.customers = customerResult.counters;
      if (customerResult.error) errors.push(`customers: ${customerResult.error}`);
    }

    // Coupons before orders, for the same reason customers come before them:
    // an order can only link to a coupon row that already exists. A platform
    // without discount codes skips the step entirely rather than failing it.
    if (adapter.capabilities.coupons && adapter.listCoupons) {
      attempted += 1;
      const couponResult = await this.runResource((counters) =>
        this.pullCoupons(adapter, store.id, updatedSince, counters),
      );
      stats.coupons = couponResult.counters;
      if (couponResult.error) errors.push(`coupons: ${couponResult.error}`);
    }

    attempted += 1;
    const orderResult = await this.runResource((counters) =>
      this.pullOrders(adapter, store.id, updatedSince, counters),
    );
    stats.orders = orderResult.counters;
    if (orderResult.error) errors.push(`orders: ${orderResult.error}`);

    const failedRecords = Object.values(stats).reduce((sum, c) => sum + c.failed, 0);
    let status: SyncStatus =
      errors.length >= attempted
        ? 'FAILED'
        : errors.length > 0 || failedRecords > 0
          ? 'PARTIAL'
          : 'SUCCESS';

    if (status === 'SUCCESS') {
      // Watermarked with the run's START, not its end: anything changed while
      // the sync was in flight must be picked up by the next incremental run.
      await this.prisma.store.update({
        where: { id: store.id },
        data: { lastSyncedAt: run.startedAt },
      });

      // Commissions are derived from what we have just pulled, so the ledger is
      // rebuilt in the same breath: an order that was cancelled upstream must
      // not leave money owed to a partner behind it.
      try {
        const ledger = await this.commissions.recalculateForStore(store.id, {
          since: updatedSince ?? null,
        });
        stats.commissions = {
          created: ledger.created,
          // A cancellation is an edit to an entry that already existed.
          updated: ledger.updated + ledger.cancelled,
          failed: 0,
        };
      } catch (error) {
        // The pull itself worked, so nothing is rolled back — but a run whose
        // ledger is stale has not fully done its job and must say so.
        stats.commissions = { created: 0, updated: 0, failed: 1 };
        errors.push(`commissions: ${describeError(error)}`);
        status = 'PARTIAL';
      }
    }

    this.logger.log(`Sync ${run.id} finished as ${status}`);
    return this.finishRun(run.id, status, stats, errors.length ? errors.join(' | ') : null);
  }

  private async runResource(
    work: (counters: ResourceCounters) => Promise<void>,
  ): Promise<{ counters: ResourceCounters; error: string | null }> {
    const counters = emptyCounters();
    try {
      await work(counters);
      return { counters, error: null };
    } catch (error) {
      // The counters keep whatever was already written before the blow-up.
      return { counters, error: describeError(error) };
    }
  }

  private async finishRun(
    runId: string,
    status: SyncStatus,
    stats: SyncStats,
    error: string | null,
  ): Promise<SyncRun> {
    return this.prisma.syncRun.update({
      where: { id: runId },
      data: {
        status,
        finishedAt: new Date(),
        stats: stats as unknown as Prisma.InputJsonValue,
        error: error ? error.slice(0, MAX_ERROR_LENGTH) : null,
      },
    });
  }

  private resolveUpdatedSince(
    store: Store,
    trigger: SyncTrigger,
    options: SyncOptions,
    adapter: EcommerceAdapter,
  ): Date | undefined {
    if (options.full) return undefined;
    if (!adapter.capabilities.incrementalSync) return undefined;
    if (options.updatedSince) return options.updatedSince;

    const incrementalTrigger = trigger === 'SCHEDULED' || trigger === 'WEBHOOK';
    if (incrementalTrigger && store.lastSyncedAt) return store.lastSyncedAt;
    return undefined;
  }

  // --- Resources -----------------------------------------------------------

  private async pullStoreProfile(
    adapter: EcommerceAdapter,
    storeId: string,
    counters: ResourceCounters,
  ): Promise<void> {
    await this.applyStoreProfile(storeId, await adapter.getStore());
    counters.updated += 1;
  }

  private async applyStoreProfile(storeId: string, profile: CanonicalStore): Promise<void> {
    await this.prisma.store.update({
      where: { id: storeId },
      data: {
        name: profile.name,
        domain: profile.domain,
        email: profile.email,
        currency: profile.currency,
        country: profile.country,
        language: profile.language,
        ...(profile.timezone ? { timezone: profile.timezone } : {}),
        logoUrl: profile.logoUrl,
      },
    });
  }

  private async pullProducts(
    adapter: EcommerceAdapter,
    storeId: string,
    updatedSince: Date | undefined,
    counters: ResourceCounters,
  ): Promise<void> {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await adapter.listProducts({
        page,
        perPage: SYNC_PAGE_SIZE,
        ...(updatedSince ? { updatedSince } : {}),
      });

      for (const product of result.items) {
        try {
          await this.upsertProduct(storeId, product, counters);
        } catch (error) {
          counters.failed += 1;
          this.logger.warn(
            `Product ${product.externalId} failed to sync: ${describeError(error)}`,
          );
        }
      }

      if (!result.hasNextPage) break;
    }
  }

  private async pullCustomers(
    adapter: EcommerceAdapter,
    storeId: string,
    updatedSince: Date | undefined,
    counters: ResourceCounters,
  ): Promise<void> {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await adapter.listCustomers({
        page,
        perPage: SYNC_PAGE_SIZE,
        ...(updatedSince ? { updatedSince } : {}),
      });

      for (const customer of result.items) {
        try {
          await this.upsertCustomer(storeId, customer, counters);
        } catch (error) {
          counters.failed += 1;
          this.logger.warn(
            `Customer ${customer.externalId} failed to sync: ${describeError(error)}`,
          );
        }
      }

      if (!result.hasNextPage) break;
    }
  }

  private async pullCoupons(
    adapter: EcommerceAdapter,
    storeId: string,
    updatedSince: Date | undefined,
    counters: ResourceCounters,
  ): Promise<void> {
    // Captured before the loop so the optional method survives narrowing.
    const listCoupons = adapter.listCoupons;
    if (!listCoupons) return;

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await listCoupons.call(adapter, {
        page,
        perPage: SYNC_PAGE_SIZE,
        ...(updatedSince ? { updatedSince } : {}),
      });

      for (const coupon of result.items) {
        try {
          await this.upsertCoupon(storeId, coupon, counters);
        } catch (error) {
          counters.failed += 1;
          this.logger.warn(`Coupon ${coupon.code} failed to sync: ${describeError(error)}`);
        }
      }

      if (!result.hasNextPage) break;
    }
  }

  private async pullOrders(
    adapter: EcommerceAdapter,
    storeId: string,
    updatedSince: Date | undefined,
    counters: ResourceCounters,
  ): Promise<void> {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await adapter.listOrders({
        page,
        perPage: SYNC_PAGE_SIZE,
        ...(updatedSince ? { updatedSince } : {}),
      });

      // Catalog/customer ids are resolved once per page instead of per order.
      const links = await this.buildLinkMaps(storeId, result.items);

      for (const order of result.items) {
        try {
          await this.upsertOrder(storeId, order, counters, links);
        } catch (error) {
          counters.failed += 1;
          this.logger.warn(`Order ${order.externalId} failed to sync: ${describeError(error)}`);
        }
      }

      if (!result.hasNextPage) break;
    }
  }

  // --- Upserts -------------------------------------------------------------

  private async upsertProduct(
    storeId: string,
    product: CanonicalProduct,
    counters: ResourceCounters,
  ): Promise<string> {
    const key = { storeId_externalId: { storeId, externalId: product.externalId } };

    const existing = await this.prisma.product.findUnique({
      where: key,
      select: { id: true },
    });

    const data = {
      name: product.name,
      description: product.description,
      handle: product.handle,
      status: product.status,
      brand: product.brand,
      tags: product.tags,
      categories: product.categories,
      imageUrl: product.imageUrl,
      images: product.images,
      publishedAt: product.publishedAt,
      externalCreatedAt: product.externalCreatedAt,
      externalUpdatedAt: product.externalUpdatedAt,
      metadata: toJson(product.metadata),
    };

    const row = await this.prisma.product.upsert({
      where: key,
      create: { storeId, externalId: product.externalId, ...data },
      update: data,
      select: { id: true },
    });

    await this.syncVariants(row.id, product.variants);

    if (existing) counters.updated += 1;
    else counters.created += 1;

    return row.id;
  }

  private async syncVariants(
    productId: string,
    variants: CanonicalProductVariant[],
  ): Promise<void> {
    for (const variant of variants) {
      const data = {
        name: variant.name,
        sku: variant.sku,
        barcode: variant.barcode,
        price: variant.price,
        compareAtPrice: variant.compareAtPrice,
        stock: variant.stock,
        stockManaged: variant.stockManaged,
        weight: variant.weight,
        position: variant.position,
        attributes: toJson(variant.attributes ?? undefined),
        externalCreatedAt: variant.externalCreatedAt,
        externalUpdatedAt: variant.externalUpdatedAt,
      };

      // costPrice is deliberately absent from `update`.
      //
      // Cost is OUR data: the operator types it in to get margin and profit, and
      // most platforms leave the field empty. Including it here meant every sync
      // overwrote a hand-entered cost with the platform's blank — the operator
      // would fill in 300 costs and lose them on the next "Sincronizar".
      // On CREATE we still seed from the platform, since a value there is better
      // than nothing for a variant we have never seen.
      await this.prisma.productVariant.upsert({
        where: { productId_externalId: { productId, externalId: variant.externalId } },
        create: { productId, externalId: variant.externalId, ...data, costPrice: variant.costPrice },
        update: data,
      });
    }

    // Variants removed upstream would otherwise linger and pollute inventory
    // counts. Order history survives it: OrderItem denormalises the sale and
    // its variant link is SET NULL. Skipped when the payload has no variants
    // at all, so a truncated response can never wipe a catalog.
    if (variants.length > 0) {
      await this.prisma.productVariant.deleteMany({
        where: { productId, externalId: { notIn: variants.map((v) => v.externalId) } },
      });
    }
  }

  private async upsertCustomer(
    storeId: string,
    customer: CanonicalCustomer,
    counters: ResourceCounters,
  ): Promise<string> {
    const key = { storeId_externalId: { storeId, externalId: customer.externalId } };

    const existing = await this.prisma.customer.findUnique({
      where: key,
      select: { id: true },
    });

    const data = {
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      document: customer.document,
      note: customer.note,
      acceptsMarketing: customer.acceptsMarketing,
      isActive: customer.isActive,
      city: customer.city,
      state: customer.state,
      country: customer.country,
      externalCreatedAt: customer.externalCreatedAt,
      externalUpdatedAt: customer.externalUpdatedAt,
      metadata: toJson(customer.metadata),
    };

    const row = await this.prisma.customer.upsert({
      where: key,
      create: { storeId, externalId: customer.externalId, ...data },
      update: data,
      select: { id: true },
    });

    if (existing) counters.updated += 1;
    else counters.created += 1;

    return row.id;
  }

  /**
   * Coupons are keyed by CODE, not by external id: the code is what an order
   * quotes, it is stable, and a coupon the operator created here to track a
   * partner has no external id at all.
   *
   * `partnerId`, `commissionBasis` and `commissionPercent` are deliberately
   * absent from the payload. They are ours, the platform knows nothing about
   * them, and a sync must never undo what the operator configured.
   */
  private async upsertCoupon(
    storeId: string,
    coupon: CanonicalCoupon,
    counters: ResourceCounters,
  ): Promise<string> {
    const key = { storeId_code: { storeId, code: coupon.code } };

    const existing = await this.prisma.coupon.findUnique({
      where: key,
      select: { id: true },
    });

    if (coupon.externalId) {
      // A coupon renamed upstream arrives as a new code carrying an id we have
      // already filed under the old one. The old row stays (orders reference
      // it) but has to release the external id, which is unique per store.
      await this.prisma.coupon.updateMany({
        where: { storeId, externalId: coupon.externalId, code: { not: coupon.code } },
        data: { externalId: null },
      });
    }

    const data = {
      externalId: coupon.externalId,
      type: coupon.type,
      value: coupon.value,
      isValid: coupon.isValid,
      maxUses: coupon.maxUses,
      platformUsedCount: coupon.usedCount,
      startsAt: coupon.startsAt,
      endsAt: coupon.endsAt,
      minPrice: coupon.minPrice,
      externalCreatedAt: coupon.externalCreatedAt,
      externalUpdatedAt: coupon.externalUpdatedAt,
      metadata: toJson(coupon.metadata),
    };

    const row = await this.prisma.coupon.upsert({
      where: key,
      create: { storeId, code: coupon.code, ...data },
      update: data,
      select: { id: true },
    });

    if (existing) counters.updated += 1;
    else counters.created += 1;

    return row.id;
  }

  private async ensureCustomer(
    adapter: EcommerceAdapter,
    storeId: string,
    externalCustomerId: string,
  ): Promise<void> {
    if (!adapter.capabilities.customers) return;

    const existing = await this.prisma.customer.findUnique({
      where: { storeId_externalId: { storeId, externalId: externalCustomerId } },
      select: { id: true },
    });
    if (existing) return;

    try {
      const customer = await adapter.getCustomer(externalCustomerId);
      if (customer) await this.upsertCustomer(storeId, customer, emptyCounters());
    } catch (error) {
      // A missing customer must never cost us the order.
      this.logger.warn(
        `Could not fetch customer ${externalCustomerId}: ${describeError(error)}`,
      );
    }
  }

  private async upsertOrder(
    storeId: string,
    order: CanonicalOrder,
    counters: ResourceCounters,
    prefetched?: LinkMaps,
  ): Promise<string> {
    const links = prefetched ?? (await this.buildLinkMaps(storeId, [order]));
    const key = { storeId_externalId: { storeId, externalId: order.externalId } };

    const existing = await this.prisma.order.findUnique({
      where: key,
      select: { id: true },
    });

    const customerId = order.externalCustomerId
      ? (links.customers.get(order.externalCustomerId) ?? null)
      : null;

    const data = {
      number: order.number,
      contactName: order.contactName,
      contactEmail: order.contactEmail,
      contactPhone: order.contactPhone,
      status: order.status,
      paymentStatus: order.paymentStatus,
      fulfillmentStatus: order.fulfillmentStatus,
      subtotal: order.subtotal,
      discount: order.discount,
      discountCoupon: order.discountCoupon,
      discountGateway: order.discountGateway,
      shipping: order.shipping,
      tax: order.tax,
      total: order.total,
      currency: order.currency,
      gateway: order.gateway,
      paymentMethod: order.paymentMethod,
      paymentMethodKind: order.paymentMethodKind,
      cardBrand: order.cardBrand,
      installments: order.installments,
      shippingMethod: order.shippingMethod,
      shippingCity: order.shippingCity,
      shippingState: order.shippingState,
      shippingZip: order.shippingZip,
      shippingCountry: order.shippingCountry,
      trackingNumber: order.trackingNumber,
      placedAt: order.placedAt,
      paidAt: order.paidAt,
      cancelledAt: order.cancelledAt,
      closedAt: order.closedAt,
      externalCreatedAt: order.externalCreatedAt,
      externalUpdatedAt: order.externalUpdatedAt,
      metadata: toJson(order.metadata),
    };

    const orderId = await this.prisma.$transaction(async (tx) => {
      const row = await tx.order.upsert({
        where: key,
        create: { storeId, externalId: order.externalId, customerId, ...data },
        // Only overwrite the link when we actually resolved one, so a customer
        // that has not been synced yet cannot unlink an order.
        update: { ...data, ...(customerId ? { customerId } : {}) },
        select: { id: true },
      });

      // Serialise everything that follows on THIS order.
      //
      // A full sync and an order/* webhook can reach the same order at the same
      // moment. Both then delete the order's items and re-insert them; because
      // each transaction only sees its own deletes, both inserts survive and the
      // order ends up with every line twice — doubling its units in every
      // metric. Taking the row lock here makes the second transaction wait for
      // the first to commit, so it deletes rows that actually exist.
      await tx.$executeRaw`SELECT id FROM orders WHERE id = ${row.id} FOR UPDATE`;

      // Line items are replaced wholesale rather than diffed: they carry no
      // stable external id on every platform (Nuvemshop reuses ids across
      // edits, Shopify renumbers them), and an order holds a handful of rows,
      // so a delete + insert inside the transaction is both cheaper and
      // strictly idempotent.
      await tx.orderItem.deleteMany({ where: { orderId: row.id } });

      if (order.items.length > 0) {
        await tx.orderItem.createMany({
          data: order.items.map((item) => ({
            orderId: row.id,
            externalId: item.externalId,
            productId: item.externalProductId
              ? (links.products.get(item.externalProductId) ?? null)
              : null,
            variantId: resolveVariantId(links, item.externalProductId, item.externalVariantId),
            externalProductId: item.externalProductId,
            externalVariantId: item.externalVariantId,
            name: item.name,
            variantName: item.variantName,
            sku: item.sku,
            imageUrl: item.imageUrl,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
            total: item.total,
          })),
        });
      }

      // Same reasoning as the line items: replaced wholesale so a re-sync is
      // idempotent. `couponId` is a soft link — an order that quotes a coupon
      // we have never seen still records the code it used.
      await tx.orderCoupon.deleteMany({ where: { orderId: row.id } });

      const couponLines = dedupeOrderCoupons(order.coupons);
      if (couponLines.length > 0) {
        await tx.orderCoupon.createMany({
          data: couponLines.map((line) => ({
            orderId: row.id,
            couponId: links.coupons.get(normalizeCode(line.code)) ?? null,
            code: line.code,
            discountAmount: line.discountAmount,
          })),
        });
      }

      return row.id;
    });

    if (existing) counters.updated += 1;
    else counters.created += 1;

    return orderId;
  }

  /**
   * Resolves the local ids for the customers, products and variants referenced
   * by a batch of orders. Anything not in our catalog stays null — losing a
   * product must never mean losing the sale.
   */
  private async buildLinkMaps(storeId: string, orders: CanonicalOrder[]): Promise<LinkMaps> {
    const customerIds = new Set<string>();
    const productIds = new Set<string>();
    const variantIds = new Set<string>();
    const couponCodes = new Set<string>();

    for (const order of orders) {
      if (order.externalCustomerId) customerIds.add(order.externalCustomerId);
      for (const item of order.items) {
        if (item.externalProductId) productIds.add(item.externalProductId);
        if (item.externalVariantId) variantIds.add(item.externalVariantId);
      }
      for (const coupon of order.coupons) {
        if (coupon.code.trim()) couponCodes.add(coupon.code.trim());
      }
    }

    const maps: LinkMaps = {
      customers: new Map(),
      products: new Map(),
      variants: new Map(),
      variantsByExternalId: new Map(),
      coupons: new Map(),
    };

    if (customerIds.size > 0) {
      const rows = await this.prisma.customer.findMany({
        where: { storeId, externalId: { in: [...customerIds] } },
        select: { id: true, externalId: true },
      });
      for (const row of rows) maps.customers.set(row.externalId, row.id);
    }

    if (productIds.size > 0) {
      const rows = await this.prisma.product.findMany({
        where: { storeId, externalId: { in: [...productIds] } },
        select: { id: true, externalId: true },
      });
      for (const row of rows) maps.products.set(row.externalId, row.id);
    }

    if (variantIds.size > 0) {
      const rows = await this.prisma.productVariant.findMany({
        where: { product: { storeId }, externalId: { in: [...variantIds] } },
        select: { id: true, externalId: true, product: { select: { externalId: true } } },
      });
      for (const row of rows) {
        maps.variants.set(variantKey(row.product.externalId, row.externalId), row.id);
        // Fallback for line items that name a variant but not its product.
        if (!maps.variantsByExternalId.has(row.externalId)) {
          maps.variantsByExternalId.set(row.externalId, row.id);
        }
      }
    }

    return maps;
  }
}

// --- Helpers ---------------------------------------------------------------

interface LinkMaps {
  customers: Map<string, string>;
  products: Map<string, string>;
  /** Keyed by `${externalProductId}::${externalVariantId}`. */
  variants: Map<string, string>;
  variantsByExternalId: Map<string, string>;
  /** Keyed by the normalised coupon code. */
  coupons: Map<string, string>;
}

/** Coupon codes are matched case- and whitespace-insensitively. */
function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

/**
 * One row per code, because OrderCoupon is unique on (orderId, code) and a
 * payload that repeats a code would otherwise fail the whole order's write.
 * Repeated codes have their amounts merged rather than dropped.
 */
function dedupeOrderCoupons(
  coupons: readonly CanonicalOrderCoupon[] | undefined,
): CanonicalOrderCoupon[] {
  if (!coupons || coupons.length === 0) return [];

  const merged = new Map<string, CanonicalOrderCoupon>();
  for (const coupon of coupons) {
    const code = coupon.code?.trim();
    if (!code) continue;

    const key = normalizeCode(code);
    const existing = merged.get(key);
    if (existing) {
      existing.discountAmount += coupon.discountAmount;
      continue;
    }
    merged.set(key, { ...coupon, code });
  }

  return [...merged.values()];
}

function variantKey(externalProductId: string, externalVariantId: string): string {
  return `${externalProductId}::${externalVariantId}`;
}

function resolveVariantId(
  links: LinkMaps,
  externalProductId: string | null,
  externalVariantId: string | null,
): string | null {
  if (!externalVariantId) return null;
  if (externalProductId) {
    const scoped = links.variants.get(variantKey(externalProductId, externalVariantId));
    if (scoped) return scoped;
  }
  return links.variantsByExternalId.get(externalVariantId) ?? null;
}

function emptyCounters(): ResourceCounters {
  return { created: 0, updated: 0, failed: 0 };
}

function toJson(
  value: Record<string, unknown> | null | undefined,
): Prisma.InputJsonValue | undefined {
  if (value === null || value === undefined) return undefined;
  return value as unknown as Prisma.InputJsonValue;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
