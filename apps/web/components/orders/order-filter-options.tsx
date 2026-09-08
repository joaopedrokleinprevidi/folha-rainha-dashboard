import {
  FULFILLMENT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '@/components/shared/status-badge';
import type { FulfillmentStatus, OrderStatus, PaymentStatus } from '@/types/api';

/**
 * The vocabulary the /orders URL speaks, shared by the Server Component that
 * reads searchParams and by the client filter bar that writes them. Keeping the
 * guards here is what stops a hand-typed `?status=foo` from reaching the API
 * and turning a list page into an error page.
 */

export const ORDER_SORTS = ['placed_desc', 'placed_asc', 'total_desc', 'total_asc'] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export const DEFAULT_ORDER_SORT: OrderSort = 'placed_desc';

export const ORDER_SORT_LABELS: Record<OrderSort, string> = {
  placed_desc: 'Mais recentes',
  placed_asc: 'Mais antigos',
  total_desc: 'Maior valor',
  total_asc: 'Menor valor',
};

export const PERIOD_PRESETS = [
  { value: 'all', label: 'Tudo', days: null },
  { value: 'today', label: 'Hoje', days: 1 },
  { value: '7d', label: '7 dias', days: 7 },
  { value: '30d', label: '30 dias', days: 30 },
  { value: '90d', label: '90 dias', days: 90 },
] as const;

export type PeriodValue = (typeof PERIOD_PRESETS)[number]['value'] | 'custom';

/**
 * Presets are resolved in the store's own timezone rather than the runtime's.
 * The server renders in UTC and the browser in America/Sao_Paulo, so anything
 * derived from a bare `new Date()` would hydrate with two different answers.
 */
const STORE_TIME_ZONE = 'America/Sao_Paulo';
const DAY_MS = 86_400_000;

const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: STORE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** `YYYY-MM-DD` for the store's calendar day, N days back from now. */
function storeDay(daysAgo: number): string {
  return DAY_FORMATTER.format(new Date(Date.now() - daysAgo * DAY_MS));
}

export function periodRange(days: number | null): { from: string; to: string } | null {
  if (days === null) return null;
  return { from: storeDay(days - 1), to: storeDay(0) };
}

/** Which preset, if any, the current `from`/`to` pair spells out. */
export function matchPeriod(from: string, to: string): PeriodValue {
  if (!from && !to) return 'all';
  for (const preset of PERIOD_PRESETS) {
    const range = periodRange(preset.days);
    if (range && range.from === from && range.to === to) return preset.value;
  }
  return 'custom';
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDay(value: string | undefined): value is string {
  return value !== undefined && ISO_DAY.test(value);
}

export function isOrderSort(value: string | undefined): value is OrderSort {
  return value !== undefined && (ORDER_SORTS as readonly string[]).includes(value);
}

export function isOrderStatus(value: string | undefined): value is OrderStatus {
  return value !== undefined && Object.hasOwn(ORDER_STATUS_LABELS, value);
}

export function isPaymentStatus(value: string | undefined): value is PaymentStatus {
  return value !== undefined && Object.hasOwn(PAYMENT_STATUS_LABELS, value);
}

export function isFulfillmentStatus(value: string | undefined): value is FulfillmentStatus {
  return value !== undefined && Object.hasOwn(FULFILLMENT_STATUS_LABELS, value);
}
