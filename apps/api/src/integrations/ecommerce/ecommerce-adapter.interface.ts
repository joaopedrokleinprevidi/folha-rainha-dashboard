import {
  CanonicalCoupon,
  CanonicalCustomer,
  CanonicalOrder,
  CanonicalProduct,
  CanonicalStore,
  Platform,
} from '../../domain/ecommerce/entities';
import { Page, PageRequest } from '../../domain/ecommerce/types/pagination';

/**
 * The seam between the core and the outside world.
 *
 * Design rules that keep this honest:
 *
 * 1. Every method speaks canonical entities. No platform payload crosses it.
 * 2. Only genuinely universal operations are required. Anything a platform may
 *    not support is declared in `capabilities` and guarded by the caller, so
 *    adding WooCommerce later does not mean stubbing methods that throw.
 * 3. Inventory is deliberately absent as a resource: every platform we target
 *    stores stock on the variant, so stock is written through
 *    `updateVariantStock` and read from the synced catalog.
 */
export interface EcommerceAdapter {
  readonly platform: Platform;
  readonly capabilities: AdapterCapabilities;

  /** Identity of the connected store. Used to create/refresh the Store row. */
  getStore(): Promise<CanonicalStore>;

  listProducts(params: ListParams): Promise<Page<CanonicalProduct>>;
  getProduct(externalId: string): Promise<CanonicalProduct | null>;

  listOrders(params: ListParams): Promise<Page<CanonicalOrder>>;
  getOrder(externalId: string): Promise<CanonicalOrder | null>;

  listCustomers(params: ListParams): Promise<Page<CanonicalCustomer>>;
  getCustomer(externalId: string): Promise<CanonicalCustomer | null>;

  /**
   * Requires `capabilities.coupons`.
   *
   * Optional because discount codes, while common, are not modelled the same
   * way everywhere — and a platform that has none should not be forced to stub
   * a method that throws.
   */
  listCoupons?(params: ListParams): Promise<Page<CanonicalCoupon>>;

  // --- Optional writes. Guard with `capabilities` before calling. ----------

  /** Requires `capabilities.writeProducts`. */
  updateProduct?(
    externalId: string,
    patch: ProductWritePatch,
  ): Promise<CanonicalProduct>;

  /** Requires `capabilities.writeVariantPrice` / `writeVariantStock`. */
  updateVariant?(
    externalProductId: string,
    externalVariantId: string,
    patch: VariantWritePatch,
  ): Promise<CanonicalProduct>;

  // --- Optional webhooks. Guard with `capabilities.webhooks`. --------------

  registerWebhooks?(targetUrl: string, events?: string[]): Promise<WebhookRegistration[]>;
  listWebhooks?(): Promise<WebhookRegistration[]>;
  deleteWebhook?(externalId: string): Promise<void>;
}

export interface AdapterCapabilities {
  /** Can push name/description/status changes back to the platform. */
  writeProducts: boolean;
  writeVariantPrice: boolean;
  writeVariantStock: boolean;
  webhooks: boolean;
  /** Supports filtering lists by "updated since", enabling incremental sync. */
  incrementalSync: boolean;
  customers: boolean;
  /** Exposes discount codes, so partner commissions can be attributed. */
  coupons: boolean;
}

export interface ListParams extends PageRequest {
  /** Only records changed at or after this instant. Incremental sync. */
  updatedSince?: Date;
}

export interface ProductWritePatch {
  name?: string;
  description?: string | null;
  status?: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
}

export interface VariantWritePatch {
  price?: number;
  compareAtPrice?: number | null;
  stock?: number;
  sku?: string | null;
  costPrice?: number | null;
}

export interface WebhookRegistration {
  externalId: string;
  event: string;
  url: string;
}

/**
 * The write reached the platform and was applied, but we could not read back
 * what the platform now holds.
 *
 * This exists because "the write failed" and "we don't know what the write
 * did" have opposite consequences for the operator. A failed write means
 * nothing changed and retrying is safe. An unverified write means the store
 * ALREADY changed — telling the operator "nothing was saved" makes them retry
 * and change the storefront a second time, and leaves the dashboard showing a
 * value the store no longer has.
 *
 * An adapter throws this only after the mutating request itself succeeded.
 * Callers should treat the patch as applied: persist it locally and tell the
 * operator to sync, rather than reporting a failure.
 */
export class PlatformWriteUnverifiedError extends Error {
  constructor(
    /** Human-readable cause of the failed read-back, already in pt-BR. */
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'PlatformWriteUnverifiedError';
  }
}

/**
 * Verifying and decoding platform webhooks. Kept separate from
 * `EcommerceAdapter` because it runs BEFORE a store is identified — the
 * signature is what tells us the request is trustworthy in the first place,
 * so it cannot depend on an adapter that is built from store credentials.
 */
export interface WebhookVerifier {
  readonly platform: Platform;
  verifySignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean;
  /** Pulls the store id and resource id out of a verified payload. */
  parseEvent(payload: unknown): ParsedWebhookEvent | null;
}

export interface ParsedWebhookEvent {
  event: string;
  externalStoreId: string;
  /** Id of the resource the event is about, when the payload carries one. */
  externalResourceId: string | null;
}
