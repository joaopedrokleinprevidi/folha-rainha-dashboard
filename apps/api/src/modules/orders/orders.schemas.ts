import { z } from 'zod';
import {
  FULFILLMENT_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type FulfillmentStatus,
  type OrderStatus,
  type PaymentStatus,
} from '../../domain/ecommerce/entities';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '../../domain/ecommerce/types/pagination';
import type { PaymentMethodKind } from '../../domain/pricing/profit';
import type {
  OrderAdjustmentDto,
  OrderChannel,
  OrderSource,
} from '../sales/sales.schemas';

// --- Query parsing ---------------------------------------------------------

export const ORDER_SORTS = [
  'placed_desc',
  'placed_asc',
  'total_desc',
  'total_asc',
] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/**
 * The dashboard renders its filters as controlled inputs, so a cleared filter
 * reaches the API as `?status=`. A blank value means "absent", not "invalid".
 */
function param<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(emptyToUndefined, schema);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `from` and `to` name calendar days, not instants: `to=2026-03-31` has to
 * include everything placed on the 31st. Both accept `YYYY-MM-DD` or a full
 * ISO timestamp and are snapped to the UTC start/end of the day they name.
 */
function dayBoundary(edge: 'start' | 'end') {
  return z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(normalizeDateInput(value))), {
      message: 'Informe uma data válida (AAAA-MM-DD).',
    })
    .transform((value) => snapToDay(new Date(normalizeDateInput(value)), edge));
}

function normalizeDateInput(value: string): string {
  return DATE_ONLY.test(value) ? `${value}T00:00:00.000Z` : value;
}

function snapToDay(date: Date, edge: 'start' | 'end'): Date {
  const [hours, minutes, seconds, ms] =
    edge === 'start' ? [0, 0, 0, 0] : [23, 59, 59, 999];
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      hours,
      minutes,
      seconds,
      ms,
    ),
  );
}

export const listOrdersQuerySchema = z
  .object({
    page: param(z.coerce.number().int().min(1).default(1)),
    perPage: param(
      z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    ),
    search: param(z.string().trim().min(1).max(120).optional()),
    status: param(z.enum(ORDER_STATUSES).optional()),
    paymentStatus: param(z.enum(PAYMENT_STATUSES).optional()),
    fulfillmentStatus: param(z.enum(FULFILLMENT_STATUSES).optional()),
    from: param(dayBoundary('start').optional()),
    to: param(dayBoundary('end').optional()),
    sort: param(z.enum(ORDER_SORTS).default('placed_desc')),
    storeId: param(z.string().trim().min(1).optional()),
  })
  .refine(
    (query) =>
      !query.from || !query.to || query.from.getTime() <= query.to.getTime(),
    {
      message: 'A data inicial não pode ser maior que a data final.',
      path: ['from'],
    },
  );

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

export const orderScopeQuerySchema = z.object({
  storeId: param(z.string().trim().min(1).optional()),
});

export type OrderScopeQuery = z.infer<typeof orderScopeQuerySchema>;

// --- Responses -------------------------------------------------------------
// Mirrors apps/web/types/api.ts exactly. Money is a plain number in reais and
// dates are ISO strings; Prisma Decimal never leaves the service layer.

export interface OrderListItem {
  id: string;
  number: number;
  customerName: string | null;
  customerId: string | null;
  contactEmail: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  total: number;
  currency: string;
  itemCount: number;
  placedAt: string;
  /** PLATFORM rows belong to the sync; MANUAL rows were typed in here. */
  source: OrderSource;
  /** Where the sale actually happened. Null on anything synced. */
  channel: OrderChannel | null;
}

export interface OrderItemDto {
  id: string;
  productId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  total: number;
}

export interface OrderDetail extends OrderListItem {
  contactName: string | null;
  contactPhone: string | null;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  gateway: string | null;
  paymentMethod: string | null;
  shippingMethod: string | null;
  shippingCity: string | null;
  shippingState: string | null;
  shippingZip: string | null;
  trackingNumber: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  items: OrderItemDto[];
  /** True when this order counts toward revenue metrics. */
  countsAsRevenue: boolean;
  /** Normalised method — what a PaymentFeeRule is actually matched on. */
  paymentMethodKind: PaymentMethodKind;
  cardBrand: string | null;
  installments: number | null;
  /** Replaces the fee rules for this order alone. Null means "use the rules". */
  feeOverride: number | null;
  /** Produced for this order, so it never consumed shelf stock. */
  isOnDemand: boolean;
  notes: string | null;
  /** Money lines the platform knows nothing about. */
  adjustments: OrderAdjustmentDto[];
  /**
   * Only on the response to a manual sale whose stock decrement did not reach
   * the storefront. The sale IS registered; the shelf on the platform is not,
   * and the next sync will overwrite the local decrement. Never on a read.
   */
  warning?: string;
  /** Their net effect on profit: positive costs money, negative adds it. */
  adjustmentsTotal: number;
}
