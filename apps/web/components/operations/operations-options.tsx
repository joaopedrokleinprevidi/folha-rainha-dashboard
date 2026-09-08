/**
 * The vocabulary the four operational screens share.
 *
 * Kept in a module WITHOUT `'use client'` so the Server Components can import
 * the plain values: exports of a client module reach a Server Component as
 * references, not as data. The client controls import the very same constants,
 * so the options a select offers and the values a page accepts can never drift.
 *
 * Every value here is also a value the API's zod schemas accept, so whatever
 * lands in the URL is forwarded untouched.
 */

/** Radix Select forbids an empty item value, so "no filter" needs a sentinel. */
export const STORE_DEFAULT_VALUE = 'store';

// --- /restock --------------------------------------------------------------

/** How far back the sales velocity is measured. */
export const RESTOCK_LOOKBACK_OPTIONS = [7, 30, 60, 90] as const;
export const DEFAULT_RESTOCK_LOOKBACK = 30;

/** How many days of sales the suggested purchase should cover. */
export const RESTOCK_COVER_OPTIONS = [15, 30, 60] as const;
export const DEFAULT_RESTOCK_COVER = 30;

/** The API caps `limit` at 200; a buying list longer than that is not a list. */
export const RESTOCK_LIMIT = 100;

// --- /dead-stock -----------------------------------------------------------

/** Absent means "use the store's own `deadStockDays` setting". */
export const DEAD_STOCK_THRESHOLD_OPTIONS = [30, 60, 90, 180, 365] as const;

// --- /lapsed-customers -----------------------------------------------------

export const LAPSED_THRESHOLD_OPTIONS = [30, 60, 90, 180, 365] as const;
export const DEFAULT_LAPSED_THRESHOLD = 60;

export const LAPSED_MIN_ORDERS_OPTIONS = [1, 2, 3, 5] as const;
export const DEFAULT_LAPSED_MIN_ORDERS = 2;

// --- URL parsing -----------------------------------------------------------

export type SearchParams = Record<string, string | string[] | undefined>;

/** First value of a repeated param, trimmed; blank counts as absent. */
export function readParam(params: SearchParams, key: string): string | undefined {
  const raw = params[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function readPage(params: SearchParams): number {
  const parsed = Number(readParam(params, 'page') ?? '1');
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

/**
 * Anything not on the menu falls back to the default rather than being
 * forwarded: the API validates with zod and would answer 422, turning a
 * mistyped URL into an error screen.
 */
export function parseChoice(
  value: string | undefined,
  options: readonly number[],
  fallback: number,
): number {
  const parsed = Number(value);
  return options.includes(parsed) ? parsed : fallback;
}

/** The same, but "absent" is a legitimate answer — the store's own default. */
export function parseOptionalChoice(
  value: string | undefined,
  options: readonly number[],
): number | undefined {
  const parsed = Number(value);
  return options.includes(parsed) ? parsed : undefined;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseIsoDay(value: string | undefined): string | undefined {
  if (!value || !ISO_DAY.test(value)) return undefined;
  return Number.isNaN(new Date(value).getTime()) ? undefined : value;
}

// --- WhatsApp --------------------------------------------------------------

/**
 * A Brazilian mobile number in the shape wa.me wants: country code, no symbols.
 *
 * Phones arrive from the platform in every format there is — "(11) 98888-7777",
 * "+55 11 98888 7777", "11988887777" — and some are not phones at all. Anything
 * that cannot be a real number comes back null and the row simply gets no
 * button, which is far better than opening WhatsApp on a dead number.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');

  // Already carries the country code: 55 + DDD + 8 or 9 digits.
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
  // Bare national number: DDD + 8 or 9 digits.
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;

  return null;
}

/** "Ana Paula da Silva" -> "Ana". A first name is what you greet someone by. */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first && first.length > 1 ? first : name.trim();
}

/**
 * The whole point of the lapsed-customers screen: one tap, a message already
 * written, nothing to type on a phone.
 */
export function whatsappHref(
  phone: string | null | undefined,
  name: string,
  storeName: string,
): string | null {
  const number = whatsappNumber(phone);
  if (!number) return null;

  const message =
    `Oi, ${firstName(name)}! Tudo bem? Aqui é da ${storeName}. ` +
    'Faz um tempinho que a gente não se fala e chegaram novidades por aqui — ' +
    'quer dar uma olhada?';

  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

// --- Shared presentation ---------------------------------------------------

export type UrgencyTone = 'critical' | 'warning' | 'calm' | 'unknown';

/**
 * How alarming a "dias de estoque" figure is.
 *
 * Under a week there is no time left to buy, restock and receive; under a
 * fortnight the order has to go out this week. Above that it is simply a
 * number. The thresholds live here so the table and any future card colour
 * the same figure the same way.
 */
export function daysOfStockTone(days: number | null): UrgencyTone {
  if (days === null) return 'unknown';
  if (days < 7) return 'critical';
  if (days < 15) return 'warning';
  return 'calm';
}

export const URGENCY_TEXT: Record<UrgencyTone, string> = {
  critical: 'text-destructive',
  warning: 'text-warning-foreground dark:text-warning',
  calm: 'text-foreground',
  unknown: 'text-muted-foreground',
};

/** "30 dias", "1 dia" — the unit is spelled out everywhere a window is named. */
export function dayLabel(days: number): string {
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}

// --- /picking --------------------------------------------------------------

/**
 * A stable identity for a picking line.
 *
 * The API groups items by variant id, falling back to SKU and then to the name
 * pair — order items keep soft links, so a variant id is not always there. The
 * key mirrors that same ladder, which is what lets a ticked line stay ticked
 * while React re-renders the table.
 */
export function pickingLineKey(line: {
  variantId: string | null;
  sku: string | null;
  name: string;
  variantName: string | null;
}): string {
  if (line.variantId) return `v:${line.variantId}`;
  if (line.sku) return `s:${line.sku}`;
  return `n:${line.name}|${line.variantName ?? ''}`;
}

// --- CSV export ------------------------------------------------------------

/**
 * The five sheets the API knows how to render, spelled exactly as
 * `/api/operations/export/:resource` spells them.
 *
 * They live in this module — which carries no `'use client'` — because both
 * sides of the download need them: the client button that builds the link and
 * the Route Handler that validates it. Values exported from a client module
 * reach server code as references rather than as data, so a shared constant has
 * to sit outside that boundary.
 */
export const EXPORT_RESOURCES = [
  'orders',
  'products',
  'customers',
  'inventory',
  'commissions',
] as const;

export type ExportResource = (typeof EXPORT_RESOURCES)[number];

export function isExportResource(value: string): value is ExportResource {
  return (EXPORT_RESOURCES as readonly string[]).includes(value);
}

/**
 * The filters the export query understands, per sheet. Anything else in the URL
 * stays behind: an export answering 422 because a leftover `sort` rode along is
 * a bug nobody would think to look for.
 */
export const EXPORT_FILTER_PARAMS: Record<ExportResource, readonly string[]> = {
  orders: ['from', 'to'],
  products: [],
  customers: [],
  inventory: [],
  commissions: ['status', 'partnerId', 'couponId', 'period', 'from', 'to'],
};
