/**
 * Canonical e-commerce entities.
 *
 * These are the ONLY shapes the core knows about. An adapter's job is to turn
 * whatever its platform returns into these; from here down, nothing is allowed
 * to know that Nuvemshop exists.
 *
 * The enums are declared here rather than imported from `@prisma/client` so
 * that the domain (and its unit tests) never need a generated database client.
 * The Prisma schema mirrors these exact string values, so TypeScript fails the
 * build if the two ever drift apart.
 */

export const PLATFORMS = ['NUVEMSHOP', 'SHOPIFY', 'WOOCOMMERCE', 'MANUAL'] as const;
export type Platform = (typeof PLATFORMS)[number];

export type { PaymentMethodKind } from '../../pricing/profit';
import type { PaymentMethodKind } from '../../pricing/profit';

export const PRODUCT_STATUSES = ['ACTIVE', 'DRAFT', 'ARCHIVED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const ORDER_STATUSES = ['OPEN', 'CLOSED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'AUTHORIZED',
  'PAID',
  'PARTIALLY_PAID',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'VOIDED',
  'ABANDONED',
  'UNKNOWN',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENT_STATUSES = [
  'UNPACKED',
  'PARTIALLY_PACKED',
  'PACKED',
  'UNSHIPPED',
  'PARTIALLY_FULFILLED',
  'FULFILLED',
  'SHIPPED',
  'DELIVERED',
  'UNKNOWN',
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

// --- Store -----------------------------------------------------------------

export interface CanonicalStore {
  externalId: string;
  name: string;
  domain: string | null;
  email: string | null;
  currency: string;
  country: string;
  language: string;
  timezone: string | null;
  logoUrl: string | null;
  metadata?: Record<string, unknown>;
}

// --- Catalog ---------------------------------------------------------------

export interface CanonicalProductVariant {
  externalId: string;
  /** Label built from the variant's option values, e.g. "P / Verde". */
  name: string | null;
  sku: string | null;
  barcode: string | null;
  /** Effective selling price (promotional price when one is active). */
  price: number;
  /** Original price when the variant is on promotion, otherwise null. */
  compareAtPrice: number | null;
  costPrice: number | null;
  /** Null means the platform does not track stock for this variant. */
  stock: number | null;
  stockManaged: boolean;
  weight: number | null;
  position: number;
  attributes: Record<string, string> | null;
  externalCreatedAt: Date | null;
  externalUpdatedAt: Date | null;
}

export interface CanonicalProduct {
  externalId: string;
  name: string;
  description: string | null;
  handle: string | null;
  status: ProductStatus;
  brand: string | null;
  tags: string[];
  categories: string[];
  imageUrl: string | null;
  images: string[];
  variants: CanonicalProductVariant[];
  publishedAt: Date | null;
  externalCreatedAt: Date | null;
  externalUpdatedAt: Date | null;
  metadata?: Record<string, unknown>;
}

// --- People ----------------------------------------------------------------

export interface CanonicalCustomer {
  externalId: string;
  name: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  note: string | null;
  acceptsMarketing: boolean;
  isActive: boolean;
  city: string | null;
  state: string | null;
  country: string | null;
  externalCreatedAt: Date | null;
  externalUpdatedAt: Date | null;
  metadata?: Record<string, unknown>;
}

// --- Commerce --------------------------------------------------------------

export const COUPON_TYPES = ['PERCENTAGE', 'ABSOLUTE', 'SHIPPING', 'UNKNOWN'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

/**
 * A discount code as the platform knows it.
 *
 * Universal enough to live in the core: Nuvemshop calls it a coupon, Shopify a
 * discount code, WooCommerce a coupon. Everything WE attach to it — the partner
 * it belongs to and the commission it generates — stays out of this shape,
 * because no platform models any of that.
 */
export interface CanonicalCoupon {
  externalId: string;
  code: string;
  type: CouponType;
  value: number;
  isValid: boolean;
  maxUses: number | null;
  /** Redemptions as reported by the platform. */
  usedCount: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  minPrice: number | null;
  externalCreatedAt: Date | null;
  externalUpdatedAt: Date | null;
  metadata?: Record<string, unknown>;
}

/** A coupon applied to one order, and how much it took off that order. */
export interface CanonicalOrderCoupon {
  code: string;
  externalId: string | null;
  discountAmount: number;
}

export interface CanonicalOrderItem {
  externalId: string | null;
  externalProductId: string | null;
  externalVariantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  total: number;
}

export interface CanonicalOrder {
  externalId: string;
  number: number;
  externalCustomerId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  subtotal: number;
  discount: number;
  /**
   * The slice of `discount` that came from a coupon. Split out because it is
   * the base a partner's commission is paid on.
   */
  discountCoupon: number;
  /**
   * The slice of `discount` granted by the payment method (the "5% off on
   * Pix"). It is a discount the store gave, never the processor's fee.
   */
  discountGateway: number;
  shipping: number;
  tax: number;
  total: number;
  currency: string;
  gateway: string | null;
  paymentMethod: string | null;
  /** Normalised so fee rules survive a platform swap. */
  paymentMethodKind: PaymentMethodKind;
  cardBrand: string | null;
  installments: number | null;
  coupons: CanonicalOrderCoupon[];
  shippingMethod: string | null;
  shippingCity: string | null;
  shippingState: string | null;
  shippingZip: string | null;
  shippingCountry: string | null;
  trackingNumber: string | null;
  placedAt: Date;
  paidAt: Date | null;
  cancelledAt: Date | null;
  closedAt: Date | null;
  externalCreatedAt: Date | null;
  externalUpdatedAt: Date | null;
  items: CanonicalOrderItem[];
  metadata?: Record<string, unknown>;
}

// --- Inventory -------------------------------------------------------------

/**
 * Inventory is a READ MODEL over product variants, not a table of its own.
 *
 * Every platform we target keeps stock on the variant. Mirroring it into a
 * second table would create two sources of truth for the same number and an
 * inevitable drift bug, so `InventoryItem` is projected from variants at read
 * time instead.
 */
export type StockLevel = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK' | 'UNTRACKED';

export interface InventoryItem {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  price: number;
  costPrice: number | null;
  stock: number | null;
  stockManaged: boolean;
  level: StockLevel;
  status: ProductStatus;
}

export function resolveStockLevel(
  stock: number | null,
  stockManaged: boolean,
  lowStockThreshold: number,
): StockLevel {
  if (!stockManaged || stock === null) return 'UNTRACKED';
  if (stock <= 0) return 'OUT_OF_STOCK';
  if (stock <= lowStockThreshold) return 'LOW_STOCK';
  return 'IN_STOCK';
}
