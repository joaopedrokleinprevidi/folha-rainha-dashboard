import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  FULFILLMENT_STATUSES,
  type FulfillmentStatus,
} from '../../domain/ecommerce/entities';
import {
  EXCLUDED_ORDER_STATUSES,
  REVENUE_PAYMENT_STATUSES,
} from '../../domain/ecommerce/metrics';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  type DateRange,
} from '../../domain/ecommerce/types/pagination';
import { resolveDateRange, resolveTimezone } from '../analytics/date-range';

/**
 * The operations module: the six screens the store is actually RUN from.
 *
 * This file holds their queries, their response shapes and the handful of
 * helpers all six services share. Everything here reads the normalised models
 * only — nothing in this module knows that a platform exists, so it keeps
 * working unchanged if the store moves to Shopify or WooCommerce.
 *
 * Response shapes mirror `apps/web/types/api.ts` field for field.
 */

// --- Query parsing ---------------------------------------------------------

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** A cleared filter reaches the API as `?status=`; blank means absent. */
function param<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(emptyToUndefined, schema);
}

const optionalStoreId = param(z.string().trim().min(1).optional());

const optionalDay = param(
  z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(new Date(value).getTime()),
      'Data inválida. Use o formato AAAA-MM-DD.',
    )
    .optional(),
);

const page = param(z.coerce.number().int().min(1).default(1));
const perPage = param(
  z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
);

/** A window nobody can turn into a table scan of the whole order history. */
export const MAX_WINDOW_DAYS = 180;
/** Ten years of silence is already "never sold"; anything beyond is noise. */
const MAX_THRESHOLD_DAYS = 3650;

export const restockQuery = z.object({
  lookbackDays: param(
    z.coerce.number().int().min(1).max(MAX_WINDOW_DAYS).default(30),
  ),
  coverDays: param(
    z.coerce.number().int().min(1).max(MAX_WINDOW_DAYS).default(30),
  ),
  limit: param(z.coerce.number().int().min(1).max(200).default(50)),
  storeId: optionalStoreId,
});
export type RestockQuery = z.infer<typeof restockQuery>;

export const deadStockQuery = z.object({
  page,
  perPage,
  /** Absent means "use the store's own `deadStockDays` setting". */
  thresholdDays: param(
    z.coerce.number().int().min(1).max(MAX_THRESHOLD_DAYS).optional(),
  ),
  storeId: optionalStoreId,
});
export type DeadStockQuery = z.infer<typeof deadStockQuery>;

export const lapsedCustomersQuery = z.object({
  page,
  perPage,
  thresholdDays: param(
    z.coerce.number().int().min(1).max(MAX_THRESHOLD_DAYS).default(60),
  ),
  minOrders: param(z.coerce.number().int().min(1).max(1000).default(2)),
  storeId: optionalStoreId,
});
export type LapsedCustomersQuery = z.infer<typeof lapsedCustomersQuery>;

export const pickingListQuery = z.object({
  from: optionalDay,
  to: optionalDay,
  /** Absent means "everything paid that has not shipped yet". */
  status: param(z.enum(FULFILLMENT_STATUSES).optional()),
  storeId: optionalStoreId,
});
export type PickingListQuery = z.infer<typeof pickingListQuery>;

export const storeScopeQuery = z.object({ storeId: optionalStoreId });
export type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

export const EXPORT_RESOURCES = [
  'orders',
  'products',
  'customers',
  'inventory',
  'commissions',
] as const;
export type ExportResource = (typeof EXPORT_RESOURCES)[number];

export const exportResourceParam = z.enum(EXPORT_RESOURCES, {
  errorMap: () => ({
    message: `Recurso inválido. Use um destes: ${EXPORT_RESOURCES.join(', ')}.`,
  }),
});

export const COMMISSION_STATUSES = [
  'PENDING',
  'APPROVED',
  'PAID',
  'CANCELLED',
] as const;
export type CommissionStatusValue = (typeof COMMISSION_STATUSES)[number];

/**
 * The commissions filter, declared here because the export must not wait on
 * (nor import from) the commissions screen to be able to dump the ledger.
 */
export const commissionsExportQuery = z.object({
  status: param(z.enum(COMMISSION_STATUSES).optional()),
  partnerId: param(z.string().trim().min(1).optional()),
  couponId: param(z.string().trim().min(1).optional()),
  /** Payout bucket, "AAAA-MM". */
  period: param(
    z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Período inválido. Use AAAA-MM.')
      .optional(),
  ),
  from: optionalDay,
  to: optionalDay,
  storeId: optionalStoreId,
});
export type CommissionsExportQuery = z.infer<typeof commissionsExportQuery>;

// --- Response contract (mirrors apps/web/types/api.ts) ---------------------

export interface RestockRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  stock: number;
  dailyVelocity: number;
  daysOfStock: number | null;
  unitsSold: number;
  suggestedQuantity: number;
  price: number;
  costPrice: number | null;
}

export interface RestockResponse {
  items: RestockRow[];
  lookbackDays: number;
  coverDays: number;
  estimatedCost: number | null;
}

export interface DeadStockRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  stock: number;
  price: number;
  costPrice: number | null;
  tiedUpValue: number;
  lastSoldAt: string | null;
  daysSinceLastSale: number | null;
}

export interface DeadStockResponse {
  items: DeadStockRow[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  thresholdDays: number;
  totalTiedUpValue: number;
}

export interface LapsedCustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  ordersCount: number;
  totalSpent: number;
  averageOrderValue: number;
  lastOrderAt: string;
  daysSinceLastOrder: number;
}

export interface LapsedCustomersResponse {
  items: LapsedCustomerRow[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  thresholdDays: number;
  minOrders: number;
}

export interface PickingListLine {
  productId: string | null;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  quantity: number;
  orderNumbers: number[];
}

export interface PickingListResponse {
  range: { start: string; end: string };
  orders: Array<{
    id: string;
    number: number;
    customerName: string | null;
    itemCount: number;
    shippingMethod: string | null;
    shippingCity: string | null;
    shippingState: string | null;
  }>;
  lines: PickingListLine[];
  totalUnits: number;
}

export interface GoalProgress {
  goal: number | null;
  achieved: number;
  percent: number | null;
  expectedByNow: number | null;
  daysElapsed: number;
  daysInMonth: number;
  projected: number | null;
  onTrack: boolean | null;
}

// --- The revenue rule, borrowed rather than restated -----------------------

/**
 * `isRevenueOrder()` is the definition of a countable sale, but a predicate
 * cannot run inside a WHERE clause. These are its SQL-side forms, built from
 * the very same domain constants, so there is nothing here to keep in sync.
 */
export const revenueOrderFilter = {
  status: { notIn: [...EXCLUDED_ORDER_STATUSES] },
  paymentStatus: { in: [...REVENUE_PAYMENT_STATUSES] },
} satisfies Prisma.OrderWhereInput;

export const EXCLUDED_ORDER_STATUSES_SQL = Prisma.join([...EXCLUDED_ORDER_STATUSES]);
export const REVENUE_PAYMENT_STATUSES_SQL = Prisma.join([...REVENUE_PAYMENT_STATUSES]);

/** Anything that has not physically left the store still has to be picked. */
const SHIPPED_FULFILLMENT_STATUSES: readonly FulfillmentStatus[] = [
  'FULFILLED',
  'SHIPPED',
  'DELIVERED',
] as const;

export const UNSHIPPED_FULFILLMENT_STATUSES: FulfillmentStatus[] =
  FULFILLMENT_STATUSES.filter(
    (status) => !SHIPPED_FULFILLMENT_STATUSES.includes(status),
  );

// --- Shared helpers --------------------------------------------------------

/**
 * Prisma maps `DateTime` to `timestamp(3)` — no zone — holding a UTC value.
 * Binding an ISO string and converting it the same way keeps raw comparisons
 * independent of the database session's time zone.
 */
export function utcInstant(value: Date): Prisma.Sql {
  return Prisma.sql`(${value.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

export function toNumber(
  value: Prisma.Decimal | number | bigint | string | null | undefined,
): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'bigint') return Number(value);
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Money is reais with two decimals; float sums must not leak 0.30000000004. */
export function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Whole days between an instant and now, never negative. */
export function daysSince(value: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - value.getTime()) / 86_400_000));
}

export function serializeRange(range: DateRange): { start: string; end: string } {
  return { start: range.start.toISOString(), end: range.end.toISOString() };
}

/** The local calendar date, `AAAA-MM-DD`, as a clock in `timezone` reads it. */
export function todayInTimezone(
  timezone?: string | null,
  now: Date = new Date(),
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: resolveTimezone(timezone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '01';

  return `${read('year')}-${read('month')}-${read('day')}`;
}

/** Calendar arithmetic on a date-only string: no zone, so no DST to trip on. */
export function shiftDay(isoDay: string, days: number): string {
  const [year, month, day] = isoDay.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}`;
}

/**
 * The last `days` calendar days in the store's timezone, today included.
 *
 * Built through `resolveDateRange` so the day boundaries are the exact same
 * instants every analytics number is bucketed by — a velocity computed over a
 * window that starts an hour off would quietly disagree with the charts.
 */
export function lastCalendarDays(
  days: number,
  timezone?: string | null,
  now: Date = new Date(),
): DateRange {
  const zone = resolveTimezone(timezone);
  const today = todayInTimezone(zone, now);
  return resolveDateRange(
    { range: 'custom', from: shiftDay(today, -(days - 1)), to: today },
    zone,
    now,
  );
}
