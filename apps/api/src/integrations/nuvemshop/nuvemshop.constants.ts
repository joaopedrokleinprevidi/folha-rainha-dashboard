/**
 * Every constant that encodes a fact about the Nuvemshop/Tiendanube platform.
 *
 * Nothing outside this folder may import from here: the core is not allowed to
 * know that these values exist.
 */

import type { PaymentMethodKind } from '../../domain/pricing/profit';

/** nuvemshop.com.br is an exact alias of tiendanube.com; the API answers here. */
export const NUVEMSHOP_API_BASE_URL = 'https://api.tiendanube.com';

/** OAuth lives on the storefront host, not on the API host. */
export const NUVEMSHOP_ACCOUNT_BASE_URL = 'https://www.tiendanube.com';
export const NUVEMSHOP_TOKEN_URL = `${NUVEMSHOP_ACCOUNT_BASE_URL}/apps/authorize/token`;

/** Mirrors the default of env.NUVEMSHOP_API_VERSION, for callers without env. */
export const NUVEMSHOP_DEFAULT_API_VERSION = '2025-03';

/** Nuvemshop requires a descriptive User-Agent with a reachable contact. */
export const NUVEMSHOP_APP_NAME = 'Folha Rainha Dashboard';

export function buildUserAgent(contact: string): string {
  return `${NUVEMSHOP_APP_NAME} (${contact})`;
}

// --- Pagination ------------------------------------------------------------

/** Platform maximum. We always ask for the maximum during a sync. */
export const NUVEMSHOP_MAX_PER_PAGE = 200;
/** What a sync requests per page. */
export const DEFAULT_PER_PAGE = 200;
/** What the platform assumes when per_page is omitted. */
export const NUVEMSHOP_PLATFORM_DEFAULT_PER_PAGE = 30;

export const TOTAL_COUNT_HEADER = 'x-total-count';
export const LINK_HEADER = 'link';

// --- Rate limiting ---------------------------------------------------------

/**
 * Leaky bucket: size 40, refilled at 2 req/s. Spacing every request by 500ms
 * means a long sync drains at exactly the refill rate and never trips 429.
 */
export const RATE_LIMIT_HEADERS = {
  limit: 'x-rate-limit-limit',
  remaining: 'x-rate-limit-remaining',
  /** Milliseconds until the bucket has room again. */
  reset: 'x-rate-limit-reset',
} as const;

export const MIN_REQUEST_SPACING_MS = 500;
export const MAX_RETRY_ATTEMPTS = 3;
export const RETRY_BASE_DELAY_MS = 1000;
export const MAX_RETRY_DELAY_MS = 30_000;
export const REQUEST_TIMEOUT_MS = 30_000;

// --- Webhooks --------------------------------------------------------------

export const NUVEMSHOP_HMAC_HEADER = 'x-linkedstore-hmac-sha256';

/** The events we register on connect. Everything else is ignored on arrival. */
export const NUVEMSHOP_WEBHOOK_EVENTS = [
  'order/created',
  'order/updated',
  'order/paid',
  'order/cancelled',
  'order/fulfilled',
  'product/created',
  'product/updated',
  'product/deleted',
  'app/uninstalled',
] as const;

export type NuvemshopWebhookEvent = (typeof NUVEMSHOP_WEBHOOK_EVENTS)[number];

// --- Discounts -------------------------------------------------------------

/** The `type` values GET /coupons documents. Anything else maps to UNKNOWN. */
export const NUVEMSHOP_COUPON_TYPES = ['percentage', 'absolute', 'shipping'] as const;

// --- Payments --------------------------------------------------------------

/**
 * Payment vocabulary of the Brazilian gateways this platform fronts.
 *
 * The keys are the tokens the platform emits in `payment_details.method` and,
 * when that is missing, in `gateway`. Everything absent from this table is
 * OTHER: a fee rule for a method we cannot name would be a guess, and the
 * profit engine must never guess.
 */
export const NUVEMSHOP_PAYMENT_METHOD_ALIASES: Readonly<
  Record<string, PaymentMethodKind>
> = {
  pix: 'PIX',
  credit_card: 'CREDIT_CARD',
  credit: 'CREDIT_CARD',
  debit_card: 'DEBIT_CARD',
  debit: 'DEBIT_CARD',
  boleto: 'BOLETO',
  ticket: 'BOLETO',
  wallet: 'WALLET',
  mercadopago_wallet: 'WALLET',
  pagseguro_wallet: 'WALLET',
  bank_transfer: 'BANK_TRANSFER',
  transfer: 'BANK_TRANSFER',
  cash: 'CASH',
  money: 'CASH',
};

// --- i18n ------------------------------------------------------------------

/** Order in which we look for a usable translation. */
export const I18N_LANGUAGE_PRIORITY = ['pt', 'es', 'en'] as const;

/** Language key used when WRITING an i18n field back to the platform. */
export const NUVEMSHOP_WRITE_LANGUAGE = 'pt';
