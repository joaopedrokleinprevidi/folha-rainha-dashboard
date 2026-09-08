/**
 * Nuvemshop payload -> canonical entity.
 *
 * PURE FUNCTIONS ONLY. No decorators, no I/O, no Prisma, no logging. This is
 * the single place where a platform field name becomes a domain concept, and
 * keeping it pure is what makes it cheap to unit test against real payloads.
 *
 * Every function must survive a payload with missing, null or wrongly typed
 * fields. Sync must never die because one product had an odd shape.
 */

import {
  CanonicalCoupon,
  CanonicalCustomer,
  CanonicalOrder,
  CanonicalOrderCoupon,
  CanonicalOrderItem,
  CanonicalProduct,
  CanonicalProductVariant,
  CanonicalStore,
  CouponType,
  FulfillmentStatus,
  OrderStatus,
  PaymentStatus,
  ProductStatus,
} from '../../domain/ecommerce/entities';
// Imported from the engine itself rather than through the entities re-export:
// the fee rules that consume this value are defined next to it.
import type { PaymentMethodKind } from '../../domain/pricing/profit';
import {
  I18N_LANGUAGE_PRIORITY,
  NUVEMSHOP_PAYMENT_METHOD_ALIASES,
} from './nuvemshop.constants';
import {
  NuvemshopCategory,
  NuvemshopCoupon,
  NuvemshopCustomer,
  NuvemshopI18nField,
  NuvemshopImage,
  NuvemshopLineItem,
  NuvemshopMoney,
  NuvemshopOrder,
  NuvemshopOrderCoupon,
  NuvemshopOrderCouponEntry,
  NuvemshopPaymentDetails,
  NuvemshopProduct,
  NuvemshopStore,
  NuvemshopVariant,
} from './nuvemshop.types';

// --- Primitives ------------------------------------------------------------

/**
 * Collapses a translatable field into one string.
 *
 * Accepts either the object form ({ pt, es, en }) or a plain string, and falls
 * back through pt -> es -> en -> first non-empty value -> ''.
 */
export function pickI18n(
  field: NuvemshopI18nField | undefined,
  preferred?: string,
): string {
  if (field === null || field === undefined) return '';
  if (typeof field === 'string') return field.trim();
  if (typeof field !== 'object') return '';

  const order = preferred
    ? [preferred, ...I18N_LANGUAGE_PRIORITY]
    : [...I18N_LANGUAGE_PRIORITY];

  for (const language of order) {
    const value = field[language];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }

  for (const value of Object.values(field)) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }

  return '';
}

/** Money arrives as a decimal string. Anything unparseable becomes 0. */
export function parseMoney(value: NuvemshopMoney | undefined): number {
  return parseMoneyOrNull(value) ?? 0;
}

/** Same as `parseMoney`, but absent/invalid becomes null instead of 0. */
export function parseMoneyOrNull(value: NuvemshopMoney | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Canonical number -> the decimal string the platform expects on writes. */
export function toNuvemshopMoney(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return value.toFixed(2);
}

/** Rounds to cents, killing the float noise of unitPrice * quantity. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** ISO string -> Date. Absent or unparseable becomes null. */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseInteger(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

function toStringId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') return value.trim() || null;
  return null;
}

/** Trimmed string, or null when absent/blank. */
function text(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function nullIfEmpty(value: string): string | null {
  return value ? value : null;
}

/**
 * The object elements of a list, dropping anything that is not one.
 *
 * A truncated response can leave a null in `variants` or `products`, and
 * dereferencing it would throw halfway through a page — killing the whole sync
 * over a single malformed row. Skipping the bad element loses one record
 * instead of the other 199.
 */
function objectsIn<T>(value: readonly T[] | null | undefined): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is T => item !== null && item !== undefined && typeof item === 'object',
  );
}

function compact(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

// --- Status translators ----------------------------------------------------

/**
 * A product is ACTIVE when the storefront shows it, ARCHIVED when the merchant
 * explicitly hid it, DRAFT for everything in between (unlisted, unpublished).
 */
export function mapProductStatus(
  visibility?: string | null,
  published?: boolean | null,
): ProductStatus {
  const normalized = typeof visibility === 'string' ? visibility.toLowerCase() : null;
  if (normalized === 'visible' || published === true) return 'ACTIVE';
  if (normalized === 'hidden') return 'ARCHIVED';
  return 'DRAFT';
}

const ORDER_STATUS_MAP: Record<string, OrderStatus> = {
  open: 'OPEN',
  closed: 'CLOSED',
  cancelled: 'CANCELLED',
  canceled: 'CANCELLED',
};

/**
 * OrderStatus has no UNKNOWN member, so an unrecognised value falls back to
 * OPEN — the same default the database uses. Never throws.
 */
export function mapOrderStatus(status?: string | null): OrderStatus {
  if (typeof status !== 'string') return 'OPEN';
  return ORDER_STATUS_MAP[status.trim().toLowerCase()] ?? 'OPEN';
}

const PAYMENT_STATUS_MAP: Record<string, PaymentStatus> = {
  authorized: 'AUTHORIZED',
  pending: 'PENDING',
  paid: 'PAID',
  partially_paid: 'PARTIALLY_PAID',
  partially_refunded: 'PARTIALLY_REFUNDED',
  refunded: 'REFUNDED',
  voided: 'VOIDED',
  abandoned: 'ABANDONED',
};

export function mapPaymentStatus(status?: string | null): PaymentStatus {
  if (typeof status !== 'string') return 'UNKNOWN';
  return PAYMENT_STATUS_MAP[status.trim().toLowerCase()] ?? 'UNKNOWN';
}

const FULFILLMENT_STATUS_MAP: Record<string, FulfillmentStatus> = {
  unpacked: 'UNPACKED',
  partially_packed: 'PARTIALLY_PACKED',
  packed: 'PACKED',
  unshipped: 'UNSHIPPED',
  partially_fulfilled: 'PARTIALLY_FULFILLED',
  fulfilled: 'FULFILLED',
  shipped: 'SHIPPED',
  delivered: 'DELIVERED',
};

export function mapFulfillmentStatus(status?: string | null): FulfillmentStatus {
  if (typeof status !== 'string') return 'UNKNOWN';
  return FULFILLMENT_STATUS_MAP[status.trim().toLowerCase()] ?? 'UNKNOWN';
}

// --- Store -----------------------------------------------------------------

export function mapStore(raw: NuvemshopStore): CanonicalStore {
  const currencies = Array.isArray(raw.currencies) ? raw.currencies : [];

  return {
    externalId: toStringId(raw.id) ?? '',
    name: pickI18n(raw.name),
    domain: text(raw.domain) ?? text(raw.url) ?? text(raw.original_domain),
    email: text(raw.email) ?? text(raw.contact_email),
    currency: text(raw.main_currency) ?? text(currencies[0]) ?? 'BRL',
    country: text(raw.country) ?? 'BR',
    language: text(raw.main_language) ?? 'pt',
    // Nuvemshop does not expose a store timezone; the Store row keeps its default.
    timezone: null,
    logoUrl: text(raw.logo),
    metadata: compact({
      planName: text(raw.plan_name),
      businessName: text(raw.business_name),
      languages: Array.isArray(raw.languages) ? raw.languages : undefined,
      currencies: currencies.length ? currencies : undefined,
    }),
  };
}

// --- Catalog ---------------------------------------------------------------

function buildVariantAttributes(
  values: NuvemshopI18nField[] | null | undefined,
  attributeNames: NuvemshopI18nField[] | null | undefined,
): Record<string, string> | null {
  if (!Array.isArray(values) || values.length === 0) return null;
  if (!Array.isArray(attributeNames) || attributeNames.length === 0) return null;

  const attributes: Record<string, string> = {};
  values.forEach((value, index) => {
    const key = pickI18n(attributeNames[index]);
    const label = pickI18n(value);
    if (key && label) attributes[key] = label;
  });

  return Object.keys(attributes).length > 0 ? attributes : null;
}

/**
 * @param position Fallback position when the payload omits one (the index in
 *   the product variant array).
 * @param attributeNames The parent option names, used to label the values.
 */
export function mapVariant(
  raw: NuvemshopVariant,
  position?: number,
  attributeNames?: NuvemshopI18nField[] | null,
): CanonicalProductVariant {
  const values = Array.isArray(raw.values) ? raw.values : [];
  const name = values
    .map((value) => pickI18n(value))
    .filter(Boolean)
    .join(' / ');

  // An empty string in `stock` is how the platform says "unlimited".
  const stock = parseInteger(raw.stock ?? null);
  const stockManaged = raw.stock_management !== false && stock !== null;

  const listPrice = parseMoney(raw.price);
  const promotional = parseMoneyOrNull(raw.promotional_price);
  const onSale = promotional !== null && promotional > 0 && promotional < listPrice;

  return {
    externalId: toStringId(raw.id) ?? '',
    name: nullIfEmpty(name),
    sku: text(raw.sku),
    barcode: text(raw.barcode),
    price: onSale ? (promotional as number) : listPrice,
    compareAtPrice: onSale ? listPrice : null,
    costPrice: parseMoneyOrNull(raw.cost),
    stock,
    stockManaged,
    weight: parseMoneyOrNull(raw.weight),
    position: parseInteger(raw.position) ?? position ?? 0,
    attributes: buildVariantAttributes(values, attributeNames),
    externalCreatedAt: parseDate(raw.created_at),
    externalUpdatedAt: parseDate(raw.updated_at),
  };
}

function mapTags(tags: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(tags) ? tags.join(',') : tags;
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function mapImages(images: NuvemshopImage[] | null | undefined): string[] {
  if (!Array.isArray(images)) return [];
  return images
    .map((image, index) => ({
      src: text(image?.src),
      position: parseInteger(image?.position) ?? index,
    }))
    .filter((image): image is { src: string; position: number } => image.src !== null)
    .sort((a, b) => a.position - b.position)
    .map((image) => image.src);
}

export function mapProduct(raw: NuvemshopProduct): CanonicalProduct {
  const attributeNames = Array.isArray(raw.attributes) ? raw.attributes : null;
  const variants = objectsIn(raw.variants);
  const images = mapImages(raw.images);
  const categories = Array.isArray(raw.categories)
    ? raw.categories.map((category) => pickI18n(category?.name)).filter(Boolean)
    : [];

  return {
    externalId: toStringId(raw.id) ?? '',
    name: pickI18n(raw.name),
    description: nullIfEmpty(pickI18n(raw.description)),
    handle: nullIfEmpty(pickI18n(raw.handle)),
    status: mapProductStatus(raw.visibility, raw.published),
    brand: text(raw.brand),
    tags: mapTags(raw.tags),
    categories,
    imageUrl: images[0] ?? null,
    images,
    variants: variants.map((variant, index) =>
      mapVariant(variant, index, attributeNames),
    ),
    // The platform has no published_at on most payloads; when a product is
    // published we treat its creation as the publication moment.
    publishedAt:
      parseDate(raw.published_at) ??
      (raw.published === true ? parseDate(raw.created_at) : null),
    externalCreatedAt: parseDate(raw.created_at),
    externalUpdatedAt: parseDate(raw.updated_at),
    metadata: compact({
      visibility: text(raw.visibility),
      published: typeof raw.published === 'boolean' ? raw.published : undefined,
      freeShipping:
        typeof raw.free_shipping === 'boolean' ? raw.free_shipping : undefined,
      requiresShipping:
        typeof raw.requires_shipping === 'boolean' ? raw.requires_shipping : undefined,
      videoUrl: text(raw.video_url),
      seoTitle: nullIfEmpty(pickI18n(raw.seo_title)),
      seoDescription: nullIfEmpty(pickI18n(raw.seo_description)),
      canonicalUrl: text(raw.canonical_url),
    }),
  };
}

// --- Discounts and payments ------------------------------------------------

const COUPON_TYPE_MAP: Record<string, CouponType> = {
  percentage: 'PERCENTAGE',
  absolute: 'ABSOLUTE',
  shipping: 'SHIPPING',
};

/**
 * An unrecognised type becomes UNKNOWN instead of a guess: a coupon whose type
 * we misread would price every commission on it wrongly.
 */
export function mapCouponType(type?: string | null): CouponType {
  if (typeof type !== 'string') return 'UNKNOWN';
  return COUPON_TYPE_MAP[type.trim().toLowerCase()] ?? 'UNKNOWN';
}

/** Category ids, whether the payload sent ids or the whole category objects. */
function mapCouponCategories(categories: NuvemshopCoupon['categories']): string[] {
  if (!Array.isArray(categories)) return [];
  return categories
    .map((category) =>
      category !== null && typeof category === 'object'
        ? toStringId((category as NuvemshopCategory).id)
        : toStringId(category),
    )
    .filter((id): id is string => id !== null);
}

export function mapCoupon(raw: NuvemshopCoupon): CanonicalCoupon {
  const categories = mapCouponCategories(raw.categories);

  return {
    externalId: toStringId(raw.id) ?? '',
    code: text(raw.code) ?? '',
    type: mapCouponType(raw.type),
    value: parseMoney(raw.value),
    // Absent means the platform trimmed the field, not that the code is dead.
    isValid: raw.valid !== false,
    maxUses: parseInteger(raw.max_uses ?? null),
    usedCount: parseInteger(raw.used ?? null),
    startsAt: parseDate(raw.start_date),
    endsAt: parseDate(raw.end_date),
    minPrice: parseMoneyOrNull(raw.min_price),
    externalCreatedAt: parseDate(raw.created_at),
    externalUpdatedAt: parseDate(raw.updated_at),
    metadata: compact({
      includesShipping:
        typeof raw.includes_shipping === 'boolean' ? raw.includes_shipping : undefined,
      firstConsumerPurchase:
        typeof raw.first_consumer_purchase === 'boolean'
          ? raw.first_consumer_purchase
          : undefined,
      combinesWithOtherDiscounts:
        typeof raw.combines_with_other_discounts === 'boolean'
          ? raw.combines_with_other_discounts
          : undefined,
      categories: categories.length ? categories : undefined,
    }),
  };
}

/**
 * The payment method, normalised so a PaymentFeeRule outlives a platform swap.
 *
 * `payment_details.method` is the reliable signal; `gateway` is only consulted
 * when the order carries no details, which happens on manual and offline
 * orders. Anything we cannot name confidently is OTHER — the fee engine
 * matches on this value, so a wrong guess would silently misprice profit.
 */
export function mapPaymentMethodKind(
  paymentDetails?: NuvemshopPaymentDetails | null,
  gateway?: string | null,
): PaymentMethodKind {
  return (
    matchPaymentMethod(paymentDetails?.method) ?? matchPaymentMethod(gateway) ?? 'OTHER'
  );
}

function matchPaymentMethod(value: unknown): PaymentMethodKind | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase().replace(/[\s.-]+/g, '_');
  if (!normalized) return null;

  const exact = NUVEMSHOP_PAYMENT_METHOD_ALIASES[normalized];
  if (exact) return exact;

  // Gateways prefix the method ("pagseguro_boleto", "mercado_pago_pix"), so a
  // compound value is read segment by segment before giving up.
  for (const token of normalized.split('_')) {
    const match = NUVEMSHOP_PAYMENT_METHOD_ALIASES[token];
    if (match) return match;
  }

  return null;
}

interface OrderCouponEntry {
  code: string;
  externalId: string | null;
  /** The coupon's own slice, when the payload happened to carry one. */
  amount: number | null;
}

function asMoney(value: unknown): NuvemshopMoney {
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

function toOrderCouponEntry(entry: NuvemshopOrderCouponEntry): OrderCouponEntry | null {
  // The list is sometimes just the codes.
  if (typeof entry === 'string') {
    const code = text(entry);
    return code ? { code, externalId: null, amount: null } : null;
  }

  if (entry === null || typeof entry !== 'object') return null;

  const record = entry as NuvemshopOrderCoupon;
  const code = text(record.code);
  const externalId = toStringId(record.id);
  if (!code && !externalId) return null;

  return {
    code: code ?? '',
    externalId,
    // Not a documented field; read only so an amount the platform does send is
    // preferred over the approximation below.
    amount: parseMoneyOrNull(asMoney(record.amount) ?? asMoney(record.discount)),
  };
}

/**
 * The coupons applied to one order, each with what it took off.
 *
 * The order carries a single `discount_coupon` total, so the total is what gets
 * distributed: all of it to a lone coupon, or SPLIT EVENLY when several codes
 * were stacked. The even split is an APPROXIMATION — the platform never says
 * how much each individual code was worth — and it exists so a partner
 * commission still has a base. The parts always sum back to `discount_coupon`.
 */
export function mapOrderCoupons(
  raw: NuvemshopOrder['coupon'],
  discountCoupon: number,
): CanonicalOrderCoupon[] {
  if (!Array.isArray(raw)) return [];

  const entries = raw
    .map(toOrderCouponEntry)
    .filter((entry): entry is OrderCouponEntry => entry !== null);

  if (entries.length === 0) return [];

  // Trusted only when every entry has one; a partial set would leave the rest
  // with no honest way to share what is left.
  if (entries.every((entry) => entry.amount !== null)) {
    return entries.map((entry) => ({
      code: entry.code,
      externalId: entry.externalId,
      discountAmount: roundMoney(entry.amount as number),
    }));
  }

  const share = roundMoney(discountCoupon / entries.length);
  return entries.map((entry, index) => ({
    code: entry.code,
    externalId: entry.externalId,
    // The rounding remainder lands on the first coupon so the parts still add
    // up to the order's discount to the cent.
    discountAmount:
      index === 0 ? roundMoney(discountCoupon - share * (entries.length - 1)) : share,
  }));
}

// --- Commerce --------------------------------------------------------------

function mapLineItemImage(image: NuvemshopLineItem['image']): string | null {
  if (!image) return null;
  if (typeof image === 'string') return text(image);
  return text(image.src);
}

function mapVariantValues(values: NuvemshopLineItem['variant_values']): string | null {
  if (!values) return null;
  if (typeof values === 'string') return nullIfEmpty(values.trim());
  if (!Array.isArray(values)) return null;
  return nullIfEmpty(
    values
      .map((value) => pickI18n(value))
      .filter(Boolean)
      .join(' / '),
  );
}

export function mapOrderItem(raw: NuvemshopLineItem): CanonicalOrderItem {
  const unitPrice = parseMoney(raw.price);
  const quantity = parseInteger(raw.quantity) ?? 0;

  return {
    externalId: toStringId(raw.id),
    externalProductId: toStringId(raw.product_id),
    externalVariantId: toStringId(raw.variant_id),
    name: pickI18n(raw.name),
    variantName: mapVariantValues(raw.variant_values),
    sku: text(raw.sku),
    imageUrl: mapLineItemImage(raw.image),
    unitPrice,
    quantity,
    // Line items carry no total of their own; it is always price * quantity.
    total: roundMoney(unitPrice * quantity),
  };
}

export function mapOrder(raw: NuvemshopOrder): CanonicalOrder {
  const items = objectsIn(raw.products).map(mapOrderItem);
  const shippingAddress = raw.shipping_address ?? null;
  const paymentDetails = raw.payment_details ?? null;

  // Absent means "no coupon discount was recorded", never "infer it from the
  // order total": a guessed base would pay a partner a commission they never
  // earned.
  const discountCoupon = parseMoneyOrNull(raw.discount_coupon) ?? 0;
  const discountGateway = parseMoneyOrNull(raw.discount_gateway) ?? 0;

  return {
    externalId: toStringId(raw.id) ?? '',
    number: parseInteger(raw.number) ?? 0,
    externalCustomerId: toStringId(raw.customer?.id),
    contactName: text(raw.contact_name) ?? text(raw.customer?.name),
    contactEmail: text(raw.contact_email) ?? text(raw.customer?.email),
    contactPhone: text(raw.contact_phone) ?? text(raw.customer?.phone),
    status: mapOrderStatus(raw.status),
    paymentStatus: mapPaymentStatus(raw.payment_status),
    fulfillmentStatus: mapFulfillmentStatus(raw.shipping_status),
    subtotal: parseMoney(raw.subtotal),
    discount: parseMoney(raw.discount),
    discountCoupon,
    discountGateway,
    shipping: parseMoneyOrNull(raw.shipping) ?? parseMoney(raw.shipping_cost_customer),
    tax: parseMoney(raw.tax),
    total: parseMoney(raw.total),
    currency: text(raw.currency) ?? 'BRL',
    gateway: text(raw.gateway_name) ?? text(raw.gateway),
    paymentMethod: text(paymentDetails?.method),
    // The slug is matched first: "pagseguro" is machine vocabulary, while
    // gateway_name is whatever the merchant sees on the receipt.
    paymentMethodKind: mapPaymentMethodKind(
      paymentDetails,
      text(raw.gateway) ?? text(raw.gateway_name),
    ),
    cardBrand: text(paymentDetails?.credit_card_company),
    installments: parseInteger(paymentDetails?.installments ?? null),
    coupons: mapOrderCoupons(raw.coupon, discountCoupon),
    shippingMethod: text(raw.shipping_option) ?? text(raw.shipping_option_code),
    shippingCity: text(shippingAddress?.city),
    shippingState: text(shippingAddress?.province),
    shippingZip: text(shippingAddress?.zipcode),
    shippingCountry: text(shippingAddress?.country),
    trackingNumber: text(raw.shipping_tracking_number),
    // placedAt is not nullable: it is the axis every revenue metric buckets by.
    // Falling back to the epoch keeps a malformed payload out of live periods
    // instead of silently dating it today.
    placedAt: parseDate(raw.created_at) ?? parseDate(raw.updated_at) ?? new Date(0),
    paidAt: parseDate(raw.paid_at),
    cancelledAt: parseDate(raw.cancelled_at),
    closedAt: parseDate(raw.closed_at) ?? parseDate(raw.completed_at),
    externalCreatedAt: parseDate(raw.created_at),
    externalUpdatedAt: parseDate(raw.updated_at),
    items,
    metadata: compact({
      gatewayCode: text(raw.gateway),
      gatewayId: text(raw.gateway_id),
      creditCardCompany: text(paymentDetails?.credit_card_company),
      installments: parseInteger(paymentDetails?.installments ?? null) ?? undefined,
      // Automatic promotions. Kept apart from the coupon slice because nobody
      // typed a code for them, so they earn nobody a commission.
      promotionalDiscount: parseMoneyOrNull(
        asMoney(raw.promotional_discount?.total_discount_amount),
      ),
      trackingUrl: text(raw.shipping_tracking_url),
      note: text(raw.note),
      token: text(raw.token),
    }),
  };
}

// --- People ----------------------------------------------------------------

export function mapCustomer(raw: NuvemshopCustomer): CanonicalCustomer {
  const addresses = Array.isArray(raw.addresses) ? raw.addresses : [];
  const address = raw.default_address ?? addresses[0] ?? null;

  return {
    externalId: toStringId(raw.id) ?? '',
    name: text(raw.name) ?? '',
    email: text(raw.email),
    phone: text(raw.phone) ?? text(address?.phone),
    document: text(raw.identification),
    note: text(raw.note),
    acceptsMarketing: raw.accepts_marketing === true,
    isActive: raw.active !== false,
    city: text(address?.city),
    state: text(address?.province),
    country: text(address?.country),
    externalCreatedAt: parseDate(raw.created_at),
    externalUpdatedAt: parseDate(raw.updated_at),
    metadata: compact({
      totalSpent: parseMoneyOrNull(raw.total_spent),
      totalSpentCurrency: text(raw.total_spent_currency),
      lastOrderId: toStringId(raw.last_order_id),
    }),
  };
}
