import {
  DEFAULT_DASHBOARD_RANGE,
  RANGE_LABELS,
  parseDashboardRange,
  type DashboardRange,
} from '@/components/dashboard/range-options';
import { formatDate } from '@/lib/format';
import type { OrderChannel, OrderSource, PaymentMethodKind } from '@/types/api';

/**
 * The vocabulary the /pricing URLs speak.
 *
 * Shared by the Server Components that read `searchParams` and by the client
 * filter bar that writes them, so a filter is spelled the same on both sides
 * and a hand-typed `?channel=foo` never reaches the API.
 *
 * The period presets are imported rather than restated: they are exactly the
 * values `resolveDateRange` accepts, and the dashboard already owns that list.
 */

export type SearchParams = Record<string, string | string[] | undefined>;

/** Repeated query params arrive as arrays; only the first one is meaningful. */
export function singleParam(params: SearchParams, key: string): string | undefined {
  const raw = params[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function readPageParam(params: SearchParams): number {
  const parsed = Number(singleParam(params, 'page') ?? '1');
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

// --- Labels ----------------------------------------------------------------

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodKind, string> = {
  PIX: 'Pix',
  CREDIT_CARD: 'Cartão de crédito',
  DEBIT_CARD: 'Cartão de débito',
  BOLETO: 'Boleto',
  WALLET: 'Carteira digital',
  BANK_TRANSFER: 'Transferência',
  CASH: 'Dinheiro',
  OTHER: 'Outro',
};

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  ONLINE_STORE: 'Loja online',
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  IN_PERSON: 'Presencial',
  MARKETPLACE: 'Marketplace',
  OTHER: 'Outro',
};

export const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  PLATFORM: 'Plataforma',
  MANUAL: 'Lançamento manual',
};

/** Exactly the values `productProfitQuery.sort` accepts. */
export const PRODUCT_PROFIT_SORTS = [
  'profit_desc',
  'margin_desc',
  'margin_asc',
  'revenue_desc',
  'units_desc',
] as const;

export type ProductProfitSort = (typeof PRODUCT_PROFIT_SORTS)[number];

export const DEFAULT_PRODUCT_PROFIT_SORT: ProductProfitSort = 'profit_desc';

export const PRODUCT_PROFIT_SORT_LABELS: Record<ProductProfitSort, string> = {
  profit_desc: 'Maior lucro bruto',
  margin_desc: 'Maior margem',
  margin_asc: 'Menor margem',
  revenue_desc: 'Maior receita',
  units_desc: 'Mais vendidos',
};

// --- Guards ----------------------------------------------------------------

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDay(value: string | undefined): value is string {
  return value !== undefined && ISO_DAY.test(value);
}

export function isPaymentMethod(value: string | undefined): value is PaymentMethodKind {
  return value !== undefined && Object.hasOwn(PAYMENT_METHOD_LABELS, value);
}

export function isOrderChannel(value: string | undefined): value is OrderChannel {
  return value !== undefined && Object.hasOwn(ORDER_CHANNEL_LABELS, value);
}

export function isOrderSource(value: string | undefined): value is OrderSource {
  return value !== undefined && Object.hasOwn(ORDER_SOURCE_LABELS, value);
}

export function isProductProfitSort(value: string | undefined): value is ProductProfitSort {
  return value !== undefined && (PRODUCT_PROFIT_SORTS as readonly string[]).includes(value);
}

// --- Filter state ----------------------------------------------------------

export interface PricingFilterState {
  range: DashboardRange;
  from?: string;
  to?: string;
  channel?: OrderChannel;
  paymentMethod?: PaymentMethodKind;
  category?: string;
  source?: OrderSource;
}

/** Longest category name we will carry in the URL — a guard, not a rule. */
const MAX_CATEGORY_LENGTH = 120;

export function readPricingFilters(params: SearchParams): PricingFilterState {
  const requested = parseDashboardRange(singleParam(params, 'range'));
  const from = singleParam(params, 'from');
  const to = singleParam(params, 'to');

  // A custom window without both ends is not a window yet — falling back beats
  // handing the API a query it answers with a 422 and blanking the whole page.
  const bounded = isIsoDay(from) && isIsoDay(to);
  const range = requested === 'custom' && !bounded ? DEFAULT_DASHBOARD_RANGE : requested;

  const channel = singleParam(params, 'channel');
  const paymentMethod = singleParam(params, 'paymentMethod');
  const source = singleParam(params, 'source');
  const category = singleParam(params, 'category');

  return {
    range,
    from: range === 'custom' && bounded ? from : undefined,
    to: range === 'custom' && bounded ? to : undefined,
    channel: isOrderChannel(channel) ? channel : undefined,
    paymentMethod: isPaymentMethod(paymentMethod) ? paymentMethod : undefined,
    source: isOrderSource(source) ? source : undefined,
    category:
      category && category.length <= MAX_CATEGORY_LENGTH ? category : undefined,
  };
}

/**
 * The filter state as query params for `/api/pricing/*`.
 *
 * `channel`, `paymentMethod`, `category` and `source` are forwarded even though
 * `pricingOverviewQuery` does not declare them yet: zod strips unknown keys, so
 * they cost nothing today and start working the day the endpoint accepts them.
 * Until then the screen SAYS so instead of pretending the numbers are narrowed
 * — see `unappliedFilters` below.
 */
export function pricingApiParams(filters: PricingFilterState): Record<string, unknown> {
  return {
    range: filters.range,
    from: filters.from,
    to: filters.to,
    channel: filters.channel,
    paymentMethod: filters.paymentMethod,
    category: filters.category,
    source: filters.source,
  };
}

export const UNAPPLIED_FILTER_KEYS = [
  'channel',
  'paymentMethod',
  'category',
  'source',
] as const;

const UNAPPLIED_FILTER_LABELS: Record<(typeof UNAPPLIED_FILTER_KEYS)[number], string> = {
  channel: 'canal',
  paymentMethod: 'meio de pagamento',
  category: 'categoria',
  source: 'origem',
};

/** Which of the active filters the API is not narrowing by yet. */
export function unappliedFilters(filters: PricingFilterState): string[] {
  return UNAPPLIED_FILTER_KEYS.filter((key) => filters[key] !== undefined).map(
    (key) => UNAPPLIED_FILTER_LABELS[key],
  );
}

// --- Formatting ------------------------------------------------------------

/**
 * A plain percentage, with no leading "+".
 *
 * `formatPercent` in '@/lib/format' signs its output because it exists to show
 * a CHANGE; a margin is a level, and "+38,2%" reads as growth that never
 * happened.
 */
export function formatPercentValue(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toFixed(1).replace('.', ',')}%`;
}

/** A margin moved by N percentage points — never "N% of a percentage". */
export function formatPoints(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1).replace('.', ',')} p.p.`;
}

/**
 * Ranges are half-open — the end is midnight of the following day — so the
 * label steps back one day to name the last day actually included.
 */
export function describePeriod(range: DashboardRange, start: string, end: string): string {
  const label = RANGE_LABELS[range];
  const first = formatDate(start);
  const last = formatDate(new Date(new Date(end).getTime() - 86_400_000));
  const window = first === last ? first : `${first} a ${last}`;
  return `${label} · ${window}`;
}
