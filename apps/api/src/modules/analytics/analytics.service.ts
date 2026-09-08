import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  OrderStatus as DbOrderStatus,
  PaymentStatus as DbPaymentStatus,
} from '@prisma/client';
import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from '../../domain/ecommerce/entities';
import {
  EXCLUDED_ORDER_STATUSES,
  METRIC_DEFINITIONS,
  REVENUE_PAYMENT_STATUSES,
  isRevenueOrder,
  percentChange,
  previousPeriod,
} from '../../domain/ecommerce/metrics';
import type { DateRange } from '../../domain/ecommerce/types/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  AnalyticsRangeQuery,
  RevenueSeriesQuery,
  TopProductsQuery,
} from './analytics.schemas';
import {
  buildBuckets,
  bucketsBefore,
  pickGranularity,
  resolveDateRange,
  resolveTimezone,
  type DateBucket,
  type Granularity,
} from './date-range';

// --- Response contract (mirrors apps/web/types/api.ts) ---------------------

export interface MetricValue {
  value: number;
  previous: number;
  changePercent: number | null;
}

export interface AnalyticsOverview {
  range: { start: string; end: string };
  previousRange: { start: string; end: string };
  revenue: MetricValue;
  orders: MetricValue;
  averageOrderValue: MetricValue;
  unitsSold: MetricValue;
  definitions: Record<string, string>;
}

export interface RevenuePoint {
  date: string;
  revenue: number;
  orders: number;
}

export interface RevenueSeries {
  granularity: Granularity;
  points: RevenuePoint[];
  previousPoints: RevenuePoint[];
}

export interface TopProduct {
  productId: string | null;
  name: string;
  imageUrl: string | null;
  sku: string | null;
  unitsSold: number;
  revenue: number;
}

export interface CustomerAnalytics {
  newCustomers: MetricValue;
  returningCustomers: MetricValue;
  topCustomers: Array<{
    id: string;
    name: string;
    ordersCount: number;
    totalSpent: number;
  }>;
}

// --- The revenue rule, borrowed rather than restated -----------------------

/**
 * `isRevenueOrder()` is the definition of a countable order, but a predicate
 * cannot run inside a WHERE clause. These two sets are its SQL-side form:
 * "not cancelled" and "paid or partially paid", taken straight from the domain
 * constants so there is nothing here to keep in sync by hand.
 */
const VALID_ORDER_STATUSES = ORDER_STATUSES.filter(
  (status) => !EXCLUDED_ORDER_STATUSES.includes(status),
) as DbOrderStatus[];

const VALID_PAYMENT_STATUSES = [...REVENUE_PAYMENT_STATUSES] as DbPaymentStatus[];

/**
 * Proof that the sets above accept exactly the pairs `isRevenueOrder()` does.
 * It is a pure function of two frozen constants, so a failure here can only
 * mean the rule was changed without the filter following — and it fails loudly
 * at import time instead of quietly producing wrong money.
 */
function assertFilterMatchesRevenueRule(): void {
  const allowedStatuses = VALID_ORDER_STATUSES as readonly string[];
  const allowedPayments = VALID_PAYMENT_STATUSES as readonly string[];

  for (const status of ORDER_STATUSES) {
    for (const paymentStatus of PAYMENT_STATUSES) {
      const allowedByFilter =
        allowedStatuses.includes(status) && allowedPayments.includes(paymentStatus);
      if (allowedByFilter !== isRevenueOrder({ status, paymentStatus })) {
        throw new Error(
          `Analytics revenue filter disagrees with isRevenueOrder() for ${status}/${paymentStatus}.`,
        );
      }
    }
  }
}

assertFilterMatchesRevenueRule();

// --- SQL helpers -----------------------------------------------------------

const ORDER_ALIAS = Prisma.raw('o');
const PREVIOUS_ORDER_ALIAS = Prisma.raw('prev');

/**
 * Prisma maps `DateTime` to `timestamp(3)` — no zone — holding a UTC value.
 * Binding an ISO string and converting it the same way keeps the comparison
 * independent of whatever time zone the database session happens to be in.
 */
function utcInstant(value: Date): Prisma.Sql {
  return Prisma.sql`(${value.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

function toNumber(
  value: Prisma.Decimal | number | bigint | string | null | undefined,
): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'bigint') return Number(value);
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Money is reais with two decimals; float sums must not leak 0.30000000004. */
function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function metric(value: number, previous: number): MetricValue {
  return { value, previous, changePercent: percentChange(value, previous) };
}

function serializeRange(range: DateRange): { start: string; end: string } {
  return { start: range.start.toISOString(), end: range.end.toISOString() };
}

interface RangeTotals {
  revenue: number;
  orders: number;
  averageOrderValue: number;
  unitsSold: number;
}

interface BucketRow {
  bucket: string;
  revenue: number;
  orders: number;
}

interface TopProductRow {
  productId: string | null;
  itemName: string;
  itemSku: string | null;
  itemImageUrl: string | null;
  unitsSold: number;
  revenue: number;
}

interface CountRow {
  count: number;
}

interface TopCustomerRow {
  id: string;
  name: string;
  ordersCount: number;
  totalSpent: number;
}

/** Past this many points a line chart is noise, so we coarsen instead. */
const MAX_SERIES_POINTS = 400;

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  // --- Routes --------------------------------------------------------------

  async overview(query: AnalyticsRangeQuery): Promise<AnalyticsOverview> {
    const store = await this.storeScope.resolve(query.storeId);
    const range = resolveDateRange(query, store.timezone);
    const previous = previousPeriod(range.start, range.end);

    const [current, before] = await Promise.all([
      this.totalsFor(store.id, range),
      this.totalsFor(store.id, previous),
    ]);

    return {
      range: serializeRange(range),
      previousRange: serializeRange(previous),
      revenue: metric(current.revenue, before.revenue),
      orders: metric(current.orders, before.orders),
      averageOrderValue: metric(current.averageOrderValue, before.averageOrderValue),
      unitsSold: metric(current.unitsSold, before.unitsSold),
      definitions: { ...METRIC_DEFINITIONS },
    };
  }

  async revenueSeries(query: RevenueSeriesQuery): Promise<RevenueSeries> {
    const store = await this.storeScope.resolve(query.storeId);
    const timezone = resolveTimezone(store.timezone);
    const range = resolveDateRange(query, timezone);

    const { granularity, buckets } = this.planBuckets(range, timezone, query.granularity);
    const previousBuckets = bucketsBefore(
      buckets[0],
      buckets.length,
      granularity,
      timezone,
    );

    const [current, before] = await Promise.all([
      this.bucketedRevenue(store.id, timezone, granularity, spanOf(buckets, range)),
      this.bucketedRevenue(store.id, timezone, granularity, spanOf(previousBuckets, null)),
    ]);

    return {
      granularity,
      points: toPoints(buckets, current),
      previousPoints: toPoints(previousBuckets, before),
    };
  }

  async topProducts(query: TopProductsQuery): Promise<TopProduct[]> {
    const store = await this.storeScope.resolve(query.storeId);
    const range = resolveDateRange(query, store.timezone);
    const limit = Math.min(50, Math.max(1, Math.trunc(query.limit)));

    const rows = await this.prisma.$queryRaw<TopProductRow[]>(Prisma.sql`
      SELECT
        oi."productId"                       AS "productId",
        MIN(oi.name)                         AS "itemName",
        MIN(oi.sku)                          AS "itemSku",
        MIN(oi."imageUrl")                   AS "itemImageUrl",
        COALESCE(SUM(oi.quantity), 0)::int   AS "unitsSold",
        COALESCE(SUM(oi.total), 0)::float8   AS "revenue"
      FROM order_items oi
      JOIN orders o ON o.id = oi."orderId"
      WHERE ${this.validOrdersSql(ORDER_ALIAS, store.id, range)}
      GROUP BY oi."productId", (CASE WHEN oi."productId" IS NULL THEN oi.name END)
      ORDER BY "revenue" DESC, "unitsSold" DESC
      LIMIT ${Prisma.raw(String(limit))}
    `);

    const catalog = await this.loadCatalog(
      store.id,
      rows.map((row) => row.productId).filter((id): id is string => id !== null),
    );

    return rows.map((row) => {
      const product = row.productId ? catalog.get(row.productId) : undefined;
      return {
        productId: row.productId,
        // The catalog name wins while the product exists; once it is gone the
        // historical item name is all that is left of the sale.
        name: product?.name ?? row.itemName,
        imageUrl: product?.imageUrl ?? row.itemImageUrl,
        sku: product?.sku ?? row.itemSku,
        unitsSold: toNumber(row.unitsSold),
        revenue: money(toNumber(row.revenue)),
      };
    });
  }

  async customerAnalytics(query: AnalyticsRangeQuery): Promise<CustomerAnalytics> {
    const store = await this.storeScope.resolve(query.storeId);
    const range = resolveDateRange(query, store.timezone);
    const previous = previousPeriod(range.start, range.end);

    const [newNow, newBefore, returningNow, returningBefore, topCustomers] =
      await Promise.all([
        this.countNewCustomers(store.id, range),
        this.countNewCustomers(store.id, previous),
        this.countReturningCustomers(store.id, range),
        this.countReturningCustomers(store.id, previous),
        this.topCustomers(store.id, range),
      ]);

    return {
      newCustomers: metric(newNow, newBefore),
      returningCustomers: metric(returningNow, returningBefore),
      topCustomers,
    };
  }

  // --- Aggregation ---------------------------------------------------------

  private async totalsFor(storeId: string, range: DateRange): Promise<RangeTotals> {
    const where = this.validOrdersWhere(storeId, range);

    const [orders, items] = await Promise.all([
      this.prisma.order.aggregate({
        where,
        _sum: { total: true },
        _count: { _all: true },
      }),
      this.prisma.orderItem.aggregate({
        where: { order: where },
        _sum: { quantity: true },
      }),
    ]);

    const revenue = money(toNumber(orders._sum.total));
    const orderCount = orders._count._all;

    return {
      revenue,
      orders: orderCount,
      averageOrderValue: orderCount > 0 ? money(revenue / orderCount) : 0,
      unitsSold: toNumber(items._sum.quantity),
    };
  }

  /**
   * Revenue per bucket, truncated in the store's own timezone by Postgres so a
   * sale at 22h in São Paulo lands on the day the owner made it, not the next
   * UTC one.
   */
  private async bucketedRevenue(
    storeId: string,
    timezone: string,
    granularity: Granularity,
    window: DateRange,
  ): Promise<Map<string, { revenue: number; orders: number }>> {
    const rows = await this.prisma.$queryRaw<BucketRow[]>(Prisma.sql`
      SELECT
        to_char(
          date_trunc(
            ${granularity}::text,
            (o."placedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone}::text)
          ),
          'YYYY-MM-DD'
        )                                  AS "bucket",
        COALESCE(SUM(o.total), 0)::float8  AS "revenue",
        COUNT(*)::int                      AS "orders"
      FROM orders o
      WHERE ${this.validOrdersSql(ORDER_ALIAS, storeId, window)}
      GROUP BY 1
      ORDER BY 1
    `);

    return new Map(
      rows.map((row) => [
        row.bucket,
        { revenue: money(toNumber(row.revenue)), orders: toNumber(row.orders) },
      ]),
    );
  }

  private async countNewCustomers(storeId: string, range: DateRange): Promise<number> {
    const rows = await this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
      SELECT COUNT(*)::int AS "count"
      FROM (
        SELECT o."customerId" AS customer_id, MIN(o."placedAt") AS first_order
        FROM orders o
        WHERE o."storeId" = ${storeId}
          AND o."customerId" IS NOT NULL
          AND ${this.revenueStatusSql(ORDER_ALIAS)}
        GROUP BY o."customerId"
      ) first_orders
      WHERE first_orders.first_order >= ${utcInstant(range.start)}
        AND first_orders.first_order < ${utcInstant(range.end)}
    `);

    return toNumber(rows[0]?.count);
  }

  private async countReturningCustomers(
    storeId: string,
    range: DateRange,
  ): Promise<number> {
    const rows = await this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
      SELECT COUNT(DISTINCT o."customerId")::int AS "count"
      FROM orders o
      WHERE ${this.validOrdersSql(ORDER_ALIAS, storeId, range)}
        AND o."customerId" IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM orders prev
          WHERE prev."storeId" = o."storeId"
            AND prev."customerId" = o."customerId"
            AND ${this.revenueStatusSql(PREVIOUS_ORDER_ALIAS)}
            AND prev."placedAt" < ${utcInstant(range.start)}
        )
    `);

    return toNumber(rows[0]?.count);
  }

  private async topCustomers(
    storeId: string,
    range: DateRange,
  ): Promise<CustomerAnalytics['topCustomers']> {
    const rows = await this.prisma.$queryRaw<TopCustomerRow[]>(Prisma.sql`
      SELECT
        c.id                              AS "id",
        c.name                            AS "name",
        COUNT(*)::int                     AS "ordersCount",
        COALESCE(SUM(o.total), 0)::float8 AS "totalSpent"
      FROM orders o
      JOIN customers c ON c.id = o."customerId"
      WHERE ${this.validOrdersSql(ORDER_ALIAS, storeId, range)}
      GROUP BY c.id, c.name
      ORDER BY "totalSpent" DESC, "ordersCount" DESC
      LIMIT 5
    `);

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      ordersCount: toNumber(row.ordersCount),
      totalSpent: money(toNumber(row.totalSpent)),
    }));
  }

  private async loadCatalog(
    storeId: string,
    productIds: string[],
  ): Promise<Map<string, { name: string; imageUrl: string | null; sku: string | null }>> {
    if (productIds.length === 0) return new Map();

    const products = await this.prisma.product.findMany({
      where: { storeId, id: { in: productIds } },
      select: {
        id: true,
        name: true,
        imageUrl: true,
        variants: {
          where: { sku: { not: null } },
          orderBy: { position: 'asc' },
          take: 1,
          select: { sku: true },
        },
      },
    });

    return new Map(
      products.map((product) => [
        product.id,
        {
          name: product.name,
          imageUrl: product.imageUrl,
          sku: product.variants[0]?.sku ?? null,
        },
      ]),
    );
  }

  // --- Filters -------------------------------------------------------------

  private validOrdersWhere(storeId: string, range: DateRange): Prisma.OrderWhereInput {
    return {
      storeId,
      placedAt: { gte: range.start, lt: range.end },
      status: { in: VALID_ORDER_STATUSES },
      paymentStatus: { in: VALID_PAYMENT_STATUSES },
    };
  }

  private revenueStatusSql(alias: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`${alias}.status::text IN (${Prisma.join(VALID_ORDER_STATUSES)})
      AND ${alias}."paymentStatus"::text IN (${Prisma.join(VALID_PAYMENT_STATUSES)})`;
  }

  private validOrdersSql(
    alias: Prisma.Sql,
    storeId: string,
    range: DateRange,
  ): Prisma.Sql {
    return Prisma.sql`${alias}."storeId" = ${storeId}
      AND ${alias}."placedAt" >= ${utcInstant(range.start)}
      AND ${alias}."placedAt" < ${utcInstant(range.end)}
      AND ${this.revenueStatusSql(alias)}`;
  }

  // --- Bucket planning -----------------------------------------------------

  private planBuckets(
    range: DateRange,
    timezone: string,
    requested?: Granularity,
  ): { granularity: Granularity; buckets: DateBucket[] } {
    const automatic = pickGranularity(range);
    let granularity = requested ?? automatic;
    let buckets = buildBuckets(range, granularity, timezone);

    if (buckets.length > MAX_SERIES_POINTS && granularity !== automatic) {
      this.logger.debug(
        `Range too long for "${granularity}" buckets (${buckets.length}); using "${automatic}".`,
      );
      granularity = automatic;
      buckets = buildBuckets(range, granularity, timezone);
    }

    if (buckets.length > MAX_SERIES_POINTS && granularity !== 'month') {
      granularity = 'month';
      buckets = buildBuckets(range, granularity, timezone);
    }

    // A range shorter than one bucket still deserves one bucket to draw.
    if (buckets.length === 0) {
      buckets = buildBuckets(
        { start: range.start, end: new Date(range.start.getTime() + 1) },
        granularity,
        timezone,
      );
    }

    return { granularity, buckets };
  }
}

/**
 * The window to aggregate over. For the current series that is exactly what the
 * user asked for, so the chart adds up to the KPI cards above it. For the
 * comparison series there is no user-visible range — it is defined by its own
 * buckets — so the span covers them whole.
 */
function spanOf(buckets: DateBucket[], range: DateRange | null): DateRange {
  if (range) return range;
  return { start: buckets[0].start, end: buckets[buckets.length - 1].end };
}

function toPoints(
  buckets: DateBucket[],
  totals: Map<string, { revenue: number; orders: number }>,
): RevenuePoint[] {
  return buckets.map((bucket) => {
    const total = totals.get(bucket.key);
    return {
      // The bucket's first instant, so the browser renders the right local day.
      date: bucket.start.toISOString(),
      revenue: total?.revenue ?? 0,
      orders: total?.orders ?? 0,
    };
  });
}
