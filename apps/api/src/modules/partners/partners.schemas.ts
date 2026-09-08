import { z } from 'zod';
import type { CouponType } from '../../domain/ecommerce/entities';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '../../domain/ecommerce/types/pagination';
import type { CommissionBasis } from '../../domain/pricing/profit';

/**
 * Partners, coupons and the commission ledger.
 *
 * A coupon reaches us through the adapter because every platform has coupons.
 * The three fields below it — partner, basis and rate — are ours alone, and the
 * whole ledger is ours: no storefront models who gets paid for a sale.
 */

// --- Enums -----------------------------------------------------------------

/**
 * Declared here and pinned to the engine's own union, so adding a basis to the
 * profit engine without teaching this surface about it fails the build.
 */
export const COMMISSION_BASES = [
  'COUPON_DISCOUNT',
  'ITEMS_SUBTOTAL',
  'ORDER_NET_REVENUE',
] as const satisfies readonly CommissionBasis[];

export const COMMISSION_STATUSES = [
  'PENDING',
  'APPROVED',
  'PAID',
  'CANCELLED',
] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

// --- Parsing helpers -------------------------------------------------------

/** A cleared filter reaches the API as `?search=`; blank means absent. */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

function param<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(emptyToUndefined, schema);
}

/** Query booleans arrive as text, and `z.coerce.boolean()` reads "false" as true. */
const booleanParam = param(
  z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    return value;
  }, z.boolean().optional()),
);

const pageParam = param(z.coerce.number().int().min(1).default(1));
const perPageParam = param(
  z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
);
const idParam = param(z.string().trim().min(1).max(60).optional());

/** Payout bucket, `YYYY-MM`, the same key CommissionEntry stores. */
export const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const periodValue = z
  .string()
  .trim()
  .regex(PERIOD_PATTERN, 'Informe o período no formato AAAA-MM.');

/** Percentage paid to a partner, matching the Decimal(5,2) column. */
const percent = z
  .number({ invalid_type_error: 'Informe um valor numérico.' })
  .finite()
  .min(0, 'A comissão não pode ser negativa.')
  .max(100, 'A comissão não pode passar de 100%.')
  .transform((value) => Math.round(value * 100) / 100);

const optionalNullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value));

const optionalEmail = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z
    .string()
    .trim()
    .email('Informe um e-mail válido.')
    .max(180)
    .nullable()
    .optional(),
);

const hasAnyField = (value: Record<string, unknown>): boolean =>
  Object.values(value).some((field) => field !== undefined);

const AT_LEAST_ONE_FIELD = { message: 'Informe ao menos um campo para atualizar.' };

// --- Queries ---------------------------------------------------------------

export const storeScopeQuery = z.object({ storeId: idParam });
export type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

export const listPartnersQuery = z.object({
  page: pageParam,
  perPage: perPageParam,
  search: param(z.string().trim().min(1).max(160).optional()),
  active: booleanParam,
  storeId: idParam,
});
export type ListPartnersQuery = z.infer<typeof listPartnersQuery>;

export const listCouponsQuery = z.object({
  page: pageParam,
  perPage: perPageParam,
  search: param(z.string().trim().min(1).max(160).optional()),
  partnerId: idParam,
  /** Only `true` narrows the list; anything else leaves every coupon in. */
  withCommission: booleanParam,
  storeId: idParam,
});
export type ListCouponsQuery = z.infer<typeof listCouponsQuery>;

export const listCommissionsQuery = z.object({
  page: pageParam,
  perPage: perPageParam,
  partnerId: idParam,
  couponId: idParam,
  period: param(periodValue.optional()),
  status: param(z.enum(COMMISSION_STATUSES).optional()),
  /** Filters on the ORDER's date, in the store's timezone. `AAAA-MM-DD`. */
  from: param(z.string().trim().min(4).max(40).optional()),
  to: param(z.string().trim().min(4).max(40).optional()),
  storeId: idParam,
});
export type ListCommissionsQuery = z.infer<typeof listCommissionsQuery>;

export const payoutsQuery = z.object({
  period: param(periodValue.optional()),
  storeId: idParam,
});
export type PayoutsQuery = z.infer<typeof payoutsQuery>;

// --- Bodies ----------------------------------------------------------------

export const createPartnerBody = z.object({
  name: z.string().trim().min(1, 'Informe o nome do parceiro.').max(160),
  handle: optionalNullableText(80),
  email: optionalEmail,
  phone: optionalNullableText(40),
  document: optionalNullableText(40),
  notes: optionalNullableText(5_000),
  isActive: z.boolean().optional(),
  defaultCommissionPercent: percent.nullable().optional(),
});
export type CreatePartnerBody = z.infer<typeof createPartnerBody>;

export const updatePartnerBody = createPartnerBody
  .partial()
  .refine(hasAnyField, AT_LEAST_ONE_FIELD);
export type UpdatePartnerBody = z.infer<typeof updatePartnerBody>;

/** The only three coupon fields we own — none of them is pushed to the platform. */
export const updateCouponBody = z
  .object({
    partnerId: z.string().trim().min(1).max(60).nullable().optional(),
    commissionBasis: z.enum(COMMISSION_BASES).optional(),
    commissionPercent: percent.nullable().optional(),
  })
  .refine(hasAnyField, AT_LEAST_ONE_FIELD);
export type UpdateCouponBody = z.infer<typeof updateCouponBody>;

export const updateCommissionBody = z
  .object({
    status: z.enum(COMMISSION_STATUSES).optional(),
    note: optionalNullableText(2_000),
  })
  .refine(hasAnyField, AT_LEAST_ONE_FIELD);
export type UpdateCommissionBody = z.infer<typeof updateCommissionBody>;

/**
 * The realistic payout gesture: mark a whole partner's month as PAID at once.
 *
 * `from` is not decoration — it makes the write idempotent and safe under a
 * double click, because only entries still in that status move.
 */
export const bulkCommissionStatusBody = z
  .object({
    ids: z.array(z.string().trim().min(1).max(60)).min(1).max(500).optional(),
    partnerId: z.string().trim().min(1).max(60).optional(),
    period: periodValue.optional(),
    from: z.enum(COMMISSION_STATUSES),
    to: z.enum(COMMISSION_STATUSES),
  })
  .refine(
    (value) =>
      value.ids !== undefined ||
      (value.partnerId !== undefined && value.period !== undefined),
    {
      message:
        'Informe os lançamentos (ids) ou o parceiro e o período que serão atualizados.',
    },
  )
  .refine((value) => value.from !== value.to, {
    message: 'O status de origem e o de destino são iguais.',
    path: ['to'],
  });
export type BulkCommissionStatusBody = z.infer<typeof bulkCommissionStatusBody>;

// --- Responses -------------------------------------------------------------
// Mirrors apps/web/types/api.ts exactly.

export interface CouponDto {
  id: string;
  externalId: string | null;
  code: string;
  type: CouponType;
  value: number;
  isValid: boolean;
  maxUses: number | null;
  platformUsedCount: number | null;
  startsAt: string | null;
  endsAt: string | null;
  minPrice: number | null;
  partnerId: string | null;
  partnerName: string | null;
  commissionBasis: CommissionBasis;
  commissionPercent: number | null;
  /** Redemptions we can actually see in synced orders. */
  ordersCount: number;
  revenueGenerated: number;
  discountGiven: number;
  commissionAccrued: number;
}

export interface PartnerListItem {
  id: string;
  name: string;
  handle: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  couponCodes: string[];
  ordersCount: number;
  revenueGenerated: number;
  commissionPending: number;
  commissionPaid: number;
}

export interface PartnerPeriod {
  period: string;
  orders: number;
  revenueGenerated: number;
  commissionTotal: number;
  pending: number;
  approved: number;
  paid: number;
}

export interface PartnerDetail extends PartnerListItem {
  document: string | null;
  notes: string | null;
  defaultCommissionPercent: number | null;
  createdAt: string;
  coupons: CouponDto[];
  /** Commission totals bucketed by "YYYY-MM", newest first. */
  periods: PartnerPeriod[];
}

export interface CommissionEntryDto {
  id: string;
  orderId: string;
  orderNumber: number;
  orderPlacedAt: string;
  orderTotal: number;
  customerName: string | null;
  couponId: string;
  couponCode: string;
  partnerId: string;
  partnerName: string;
  basis: CommissionBasis;
  basisAmount: number;
  ratePercent: number;
  amount: number;
  status: CommissionStatus;
  period: string;
  paidAt: string | null;
  note: string | null;
}

export interface CommissionsSummary {
  total: number;
  pending: number;
  approved: number;
  paid: number;
  cancelled: number;
}

export interface CommissionsResponse {
  items: CommissionEntryDto[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  summary: CommissionsSummary;
}

/** What is owed to each partner in a period — the payout sheet. */
export interface PayoutRow {
  partnerId: string;
  partnerName: string;
  handle: string | null;
  period: string;
  orders: number;
  revenueGenerated: number;
  commissionTotal: number;
  pending: number;
  approved: number;
  paid: number;
}

export interface BulkCommissionStatusResult {
  updated: number;
}
