/**
 * RAW Nuvemshop/Tiendanube payloads, as the API actually returns them.
 *
 * Two deliberate choices:
 *
 * 1. Almost everything is optional. The `fields` query parameter can trim any
 *    response, older stores omit newer keys, and the mappers must survive all
 *    of it. Optionality here is what forces defensive mapping downstream.
 * 2. Money and ids are unions of string and number. The platform documents
 *    money as decimal strings and ids as numbers, but both leak the other form
 *    in practice, so parsing is always explicit.
 *
 * These types exist ONLY inside this folder.
 */

/**
 * Translatable field. Usually an object keyed by language ("pt", "es", "en"),
 * occasionally a plain string. `pickI18n` collapses either into a string.
 */
export type NuvemshopI18nField =
  | string
  | Record<string, string | null | undefined>
  | null;

/** Ids come back as numbers; we always persist them as strings. */
export type NuvemshopId = number | string;

/** Decimal money, documented as a string but not reliably so. */
export type NuvemshopMoney = string | number | null;

// --- Store -----------------------------------------------------------------

export interface NuvemshopStore {
  id: NuvemshopId;
  name?: NuvemshopI18nField;
  description?: NuvemshopI18nField;
  /** Canonical storefront URL, e.g. "https://lojafolharainha.com.br". */
  url?: string | null;
  domain?: string | null;
  original_domain?: string | null;
  email?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  main_language?: string | null;
  languages?: string[] | null;
  country?: string | null;
  main_currency?: string | null;
  currencies?: string[] | null;
  logo?: string | null;
  plan_name?: string | null;
  business_id?: string | null;
  business_name?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// --- Catalog ---------------------------------------------------------------

export interface NuvemshopImage {
  id?: NuvemshopId;
  product_id?: NuvemshopId;
  src?: string | null;
  position?: number | null;
  alt?: string[] | string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface NuvemshopInventoryLevel {
  id?: NuvemshopId;
  variant_id?: NuvemshopId;
  location_id?: string | null;
  stock?: number | string | null;
}

export interface NuvemshopVariant {
  id: NuvemshopId;
  product_id?: NuvemshopId;
  sku?: string | null;
  barcode?: string | null;
  price?: NuvemshopMoney;
  promotional_price?: NuvemshopMoney;
  cost?: NuvemshopMoney;
  /** Integer, or an empty string meaning "stock is not tracked". */
  stock?: number | string | null;
  /** Read-only on the platform. False means unlimited stock. */
  stock_management?: boolean | null;
  weight?: NuvemshopMoney;
  depth?: NuvemshopMoney;
  height?: NuvemshopMoney;
  width?: NuvemshopMoney;
  /** Option values, positionally aligned with the parent attributes list. */
  values?: NuvemshopI18nField[] | null;
  position?: number | null;
  inventory_levels?: NuvemshopInventoryLevel[] | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface NuvemshopCategory {
  id?: NuvemshopId;
  name?: NuvemshopI18nField;
  description?: NuvemshopI18nField;
  handle?: NuvemshopI18nField;
  parent?: NuvemshopId | null;
}

export type NuvemshopVisibility = 'visible' | 'unlisted' | 'hidden';

export interface NuvemshopProduct {
  id: NuvemshopId;
  name?: NuvemshopI18nField;
  /** HTML. */
  description?: NuvemshopI18nField;
  handle?: NuvemshopI18nField;
  brand?: string | null;
  /** Comma separated, e.g. "camiseta, santo daime". */
  tags?: string | string[] | null;
  /** Option names ("Tamanho", "Cor"), aligned with each variant values list. */
  attributes?: NuvemshopI18nField[] | null;
  visibility?: NuvemshopVisibility | string | null;
  published?: boolean | null;
  free_shipping?: boolean | null;
  requires_shipping?: boolean | null;
  video_url?: string | null;
  seo_title?: NuvemshopI18nField;
  seo_description?: NuvemshopI18nField;
  canonical_url?: string | null;
  categories?: NuvemshopCategory[] | null;
  variants?: NuvemshopVariant[] | null;
  images?: NuvemshopImage[] | null;
  published_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// --- Discounts -------------------------------------------------------------

/** Documented `type` values of GET /coupons. */
export type NuvemshopCouponType = 'percentage' | 'absolute' | 'shipping';

/**
 * A discount code, as returned by GET /coupons and GET /coupons/{id}.
 *
 * `used` is the redemption count the platform keeps, and `max_uses` is null
 * when the coupon is unlimited. Both are counters, not money.
 */
export interface NuvemshopCoupon {
  id: NuvemshopId;
  code?: string | null;
  type?: NuvemshopCouponType | string | null;
  /** A percentage when `type` is "percentage", otherwise an amount. */
  value?: NuvemshopMoney;
  valid?: boolean | null;
  /** How many times the code has been redeemed. */
  used?: number | string | null;
  /** Null means unlimited redemptions. */
  max_uses?: number | string | null;
  start_date?: string | null;
  end_date?: string | null;
  /** Minimum order value for the code to apply. */
  min_price?: NuvemshopMoney;
  /** Category ids the coupon is restricted to; occasionally the objects. */
  categories?: Array<NuvemshopId | NuvemshopCategory> | null;
  includes_shipping?: boolean | null;
  first_consumer_purchase?: boolean | null;
  combines_with_other_discounts?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// --- Commerce --------------------------------------------------------------

export type NuvemshopOrderStatus = 'open' | 'closed' | 'cancelled';

export type NuvemshopPaymentStatus =
  | 'authorized'
  | 'pending'
  | 'paid'
  | 'partially_paid'
  | 'abandoned'
  | 'refunded'
  | 'partially_refunded'
  | 'voided';

export type NuvemshopShippingStatus =
  | 'unpacked'
  | 'shipped'
  | 'unshipped'
  | 'delivered'
  | 'partially_packed'
  | 'partially_fulfilled';

export interface NuvemshopAddress {
  name?: string | null;
  address?: string | null;
  number?: string | null;
  floor?: string | null;
  locality?: string | null;
  city?: string | null;
  province?: string | null;
  zipcode?: string | null;
  country?: string | null;
  phone?: string | null;
}

export interface NuvemshopPaymentDetails {
  /** "pix", "credit_card", "boleto"… The gateway's own vocabulary. */
  method?: string | null;
  /** "visa", "master"… Only meaningful for card methods. */
  credit_card_company?: string | null;
  installments?: number | string | null;
}

/**
 * The automatic promotions applied to an order (a "leve 3 pague 2", a
 * storewide sale). Separate from a coupon: nobody typed a code for it, so it
 * never earns a partner a commission.
 *
 * The index signature is deliberate — the shape of `promotions_applied` varies
 * by promotion engine version and we only ever read the total off this object.
 */
export interface NuvemshopPromotionalDiscount {
  total_discount_amount?: NuvemshopMoney;
  promotions_applied?: unknown[] | null;
  [key: string]: unknown;
}

/**
 * One element of an order's `coupon` list.
 *
 * Two forms are seen in the wild: the coupon resource itself, and the bare
 * code as a string. `NuvemshopOrderCouponEntry` is what the mapper narrows.
 *
 * The object form carries no per-order amount in the documented payload — the
 * order's `discount_coupon` is the only figure — so the index signature is
 * there to let the mapper read one opportunistically without pretending the
 * platform promises it.
 */
export interface NuvemshopOrderCoupon extends Partial<NuvemshopCoupon> {
  [key: string]: unknown;
}

export type NuvemshopOrderCouponEntry = NuvemshopOrderCoupon | string;

export interface NuvemshopLineItem {
  id?: NuvemshopId;
  product_id?: NuvemshopId | null;
  variant_id?: NuvemshopId | null;
  name?: NuvemshopI18nField;
  price?: NuvemshopMoney;
  quantity?: number | string | null;
  sku?: string | null;
  /** Sometimes a plain URL, sometimes the full image object. */
  image?: NuvemshopImage | string | null;
  variant_values?: NuvemshopI18nField[] | string | null;
  properties?: Array<{ name?: string | null; value?: string | null }> | null;
  weight?: NuvemshopMoney;
  depth?: NuvemshopMoney;
  height?: NuvemshopMoney;
  width?: NuvemshopMoney;
}

export interface NuvemshopOrder {
  id: NuvemshopId;
  /** What the customer sees on the receipt. */
  number?: number | string | null;
  token?: string | null;
  status?: NuvemshopOrderStatus | string | null;
  payment_status?: NuvemshopPaymentStatus | string | null;
  shipping_status?: NuvemshopShippingStatus | string | null;
  total?: NuvemshopMoney;
  subtotal?: NuvemshopMoney;
  /** Every discount together: coupon + gateway + automatic promotions. */
  discount?: NuvemshopMoney;
  /** The slice of `discount` a coupon code took off. */
  discount_coupon?: NuvemshopMoney;
  /** The slice of `discount` the payment method granted ("5% no Pix"). */
  discount_gateway?: NuvemshopMoney;
  /** Automatic promotions; never a coupon, so never a commission base. */
  promotional_discount?: NuvemshopPromotionalDiscount | null;
  /** The coupons applied to this order — objects or bare code strings. */
  coupon?: NuvemshopOrderCouponEntry[] | null;
  shipping?: NuvemshopMoney;
  shipping_cost_customer?: NuvemshopMoney;
  tax?: NuvemshopMoney;
  currency?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  contact_identification?: string | null;
  /** Machine slug of the processor, e.g. "pagseguro", "mercadopago". */
  gateway?: string | null;
  /** The processor's own transaction/gateway identifier. */
  gateway_id?: string | null;
  /** What the merchant sees, e.g. "PagSeguro". */
  gateway_name?: string | null;
  payment_details?: NuvemshopPaymentDetails | null;
  shipping_option?: string | null;
  shipping_option_code?: string | null;
  shipping_address?: NuvemshopAddress | null;
  billing_address?: NuvemshopAddress | null;
  shipping_tracking_number?: string | null;
  shipping_tracking_url?: string | null;
  note?: string | null;
  owner_note?: string | null;
  products?: NuvemshopLineItem[] | null;
  customer?: NuvemshopCustomer | null;
  created_at?: string | null;
  updated_at?: string | null;
  paid_at?: string | null;
  cancelled_at?: string | null;
  closed_at?: string | null;
  completed_at?: string | null;
}

// --- People ----------------------------------------------------------------

export interface NuvemshopCustomer {
  id: NuvemshopId;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  identification?: string | null;
  note?: string | null;
  default_address?: NuvemshopAddress | null;
  addresses?: NuvemshopAddress[] | null;
  total_spent?: NuvemshopMoney;
  total_spent_currency?: string | null;
  last_order_id?: NuvemshopId | null;
  active?: boolean | null;
  accepts_marketing?: boolean | null;
  accepts_marketing_updated_at?: string | null;
  extra?: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// --- OAuth -----------------------------------------------------------------

export interface NuvemshopTokenResponse {
  access_token: string;
  token_type?: string;
  scope?: string | null;
  /** THE STORE ID. A number in the payload; we persist it as a string. */
  user_id: NuvemshopId;
}

// --- Webhooks --------------------------------------------------------------

export interface NuvemshopWebhookPayload {
  store_id: NuvemshopId;
  event: string;
  /** The affected resource. Absent on some app/* events. */
  id?: NuvemshopId | null;
  order_id?: NuvemshopId | null;
}

/** A webhook subscription as returned by GET/POST /webhooks. */
export interface NuvemshopWebhook {
  id: NuvemshopId;
  event: string;
  url: string;
  created_at?: string | null;
  updated_at?: string | null;
}

// --- Query parameters ------------------------------------------------------

export type NuvemshopQueryValue = string | number | boolean | Date | null | undefined;

export interface NuvemshopListParams {
  page?: number;
  per_page?: number;
  since_id?: NuvemshopId;
  created_at_min?: string;
  created_at_max?: string;
  updated_at_min?: string;
  updated_at_max?: string;
  fields?: string;
  [key: string]: NuvemshopQueryValue;
}

// --- Write payloads --------------------------------------------------------

/** Body accepted by PUT /products/{id}. */
export interface NuvemshopProductUpdateBody {
  name?: Record<string, string>;
  description?: Record<string, string>;
  handle?: Record<string, string>;
  brand?: string;
  tags?: string;
  published?: boolean;
  visibility?: NuvemshopVisibility;
  free_shipping?: boolean;
  [key: string]: unknown;
}

/** Body accepted by PUT /products/{product_id}/variants/{id}. */
export interface NuvemshopVariantUpdateBody {
  price?: string | null;
  promotional_price?: string | null;
  cost?: string | null;
  stock?: number | null;
  sku?: string | null;
  [key: string]: unknown;
}
