import { Logger } from '@nestjs/common';
import {
  CanonicalCoupon,
  CanonicalCustomer,
  CanonicalOrder,
  CanonicalProduct,
  CanonicalStore,
  Platform,
} from '../../domain/ecommerce/entities';
import {
  Page,
  PageRequest,
  buildPage,
} from '../../domain/ecommerce/types/pagination';
import {
  AdapterCapabilities,
  EcommerceAdapter,
  ListParams,
  PlatformWriteUnverifiedError,
  ProductWritePatch,
  VariantWritePatch,
  WebhookRegistration,
} from '../ecommerce/ecommerce-adapter.interface';
import { NuvemshopClient, NuvemshopListResult } from './nuvemshop.client';
import {
  DEFAULT_PER_PAGE,
  NUVEMSHOP_MAX_PER_PAGE,
  NUVEMSHOP_WEBHOOK_EVENTS,
  NUVEMSHOP_WRITE_LANGUAGE,
} from './nuvemshop.constants';
import {
  mapCoupon,
  mapCustomer,
  mapOrder,
  mapProduct,
  mapStore,
  toNuvemshopMoney,
} from './nuvemshop.mapper';
import {
  NuvemshopListParams,
  NuvemshopProductUpdateBody,
  NuvemshopVariantUpdateBody,
  NuvemshopVisibility,
  NuvemshopWebhook,
} from './nuvemshop.types';

/**
 * The Nuvemshop implementation of the core seam.
 *
 * Everything platform-shaped stops here: the client speaks HTTP, the mappers
 * speak payloads, and what leaves this class is canonical entities only.
 */
export class NuvemshopAdapter implements EcommerceAdapter {
  readonly platform: Platform = 'NUVEMSHOP';

  readonly capabilities: AdapterCapabilities = {
    writeProducts: true,
    writeVariantPrice: true,
    writeVariantStock: true,
    webhooks: true,
    incrementalSync: true,
    customers: true,
    coupons: true,
  };

  private readonly logger = new Logger(NuvemshopAdapter.name);

  constructor(private readonly client: NuvemshopClient) {}

  // --- Reads ---------------------------------------------------------------

  async getStore(): Promise<CanonicalStore> {
    return mapStore(await this.client.getStore());
  }

  async listProducts(params: ListParams): Promise<Page<CanonicalProduct>> {
    const { request, query } = toListQuery(params);
    const result = await this.client.listProducts(query);
    return toPage(result.items.map(mapProduct), result, request);
  }

  async getProduct(externalId: string): Promise<CanonicalProduct | null> {
    const raw = await this.client.getProduct(externalId);
    return raw ? mapProduct(raw) : null;
  }

  async listOrders(params: ListParams): Promise<Page<CanonicalOrder>> {
    const { request, query } = toListQuery(params);
    const result = await this.client.listOrders(query);
    return toPage(result.items.map(mapOrder), result, request);
  }

  async getOrder(externalId: string): Promise<CanonicalOrder | null> {
    const raw = await this.client.getOrder(externalId);
    return raw ? mapOrder(raw) : null;
  }

  async listCustomers(params: ListParams): Promise<Page<CanonicalCustomer>> {
    const { request, query } = toListQuery(params);
    const result = await this.client.listCustomers(query);
    return toPage(result.items.map(mapCustomer), result, request);
  }

  async getCustomer(externalId: string): Promise<CanonicalCustomer | null> {
    const raw = await this.client.getCustomer(externalId);
    return raw ? mapCustomer(raw) : null;
  }

  async listCoupons(params: ListParams): Promise<Page<CanonicalCoupon>> {
    const { request, query } = toListQuery(params);
    const result = await this.client.listCoupons(query);
    return toPage(result.items.map(mapCoupon), result, request);
  }

  // --- Writes --------------------------------------------------------------

  async updateProduct(
    externalId: string,
    patch: ProductWritePatch,
  ): Promise<CanonicalProduct> {
    const body: NuvemshopProductUpdateBody = {};

    if (patch.name !== undefined) {
      body.name = { [NUVEMSHOP_WRITE_LANGUAGE]: patch.name };
    }
    if (patch.description !== undefined) {
      body.description = { [NUVEMSHOP_WRITE_LANGUAGE]: patch.description ?? '' };
    }
    if (patch.status !== undefined) {
      Object.assign(body, toVisibility(patch.status));
    }

    return mapProduct(await this.client.updateProduct(externalId, body));
  }

  /**
   * Returns the whole product because that is what the core stores: a variant
   * write can change the product aggregate (price ranges, stock totals), so we
   * re-read it rather than patching a copy locally.
   */
  async updateVariant(
    externalProductId: string,
    externalVariantId: string,
    patch: VariantWritePatch,
  ): Promise<CanonicalProduct> {
    const body: NuvemshopVariantUpdateBody = {};

    // Canonical `price` is the effective price and `compareAtPrice` the
    // original, which is the inverse of how the platform stores a promotion:
    // there, `price` is the crossed-out number and `promotional_price` is what
    // the customer actually pays.
    //
    // A promotion is therefore TWO numbers, and a patch carrying only one of
    // them cannot express it. The tempting reading — treat the missing half as
    // "no promotion" and send promotional_price: null — silently ENDS a live
    // promotion at the moment the operator was trying to start one, so a
    // comparative that arrives without a price is left alone instead.
    const effective = patch.price;
    const original = patch.compareAtPrice;

    if (original !== undefined && effective !== undefined) {
      if (original !== null && original > effective) {
        body.price = toNuvemshopMoney(original);
        body.promotional_price = toNuvemshopMoney(effective);
      } else {
        // Either there is no promotion, or one is being deliberately ended.
        body.price = toNuvemshopMoney(effective);
        body.promotional_price = null;
      }
    } else if (effective !== undefined) {
      // Price alone: whatever promotion the store is running stays untouched.
      body.price = toNuvemshopMoney(effective);
    }

    if (patch.stock !== undefined) body.stock = Math.trunc(patch.stock);
    if (patch.sku !== undefined) body.sku = patch.sku;
    if (patch.costPrice !== undefined) body.cost = toNuvemshopMoney(patch.costPrice);

    await this.client.updateVariant(externalProductId, externalVariantId, body);

    // Past this line the store HAS changed. Everything below is a read-back, so
    // a failure here must never be reported as "nothing was saved" — that lie
    // makes the operator retry and change the storefront a second time.
    let product;
    try {
      product = await this.client.getProduct(externalProductId);
    } catch (error) {
      throw new PlatformWriteUnverifiedError(
        'A alteração foi aplicada na loja, mas não conseguimos reler o produto para confirmar.',
        error,
      );
    }

    if (!product) {
      throw new PlatformWriteUnverifiedError(
        `A alteração foi aplicada na loja, mas o produto ${externalProductId} não foi encontrado na releitura.`,
      );
    }

    return mapProduct(product);
  }

  // --- Webhooks ------------------------------------------------------------

  async registerWebhooks(
    targetUrl: string,
    events?: string[],
  ): Promise<WebhookRegistration[]> {
    const desired = events?.length ? events : [...NUVEMSHOP_WEBHOOK_EVENTS];
    const existing = await this.client.listWebhooks();
    const registrations: WebhookRegistration[] = [];

    for (const event of desired) {
      const current = existing.find((hook) => hook.event === event);

      if (current && current.url === targetUrl) {
        registrations.push(toRegistration(current));
        continue;
      }

      // The URL changed (new deploy, new tunnel): the platform allows a single
      // subscription per event, so the stale one has to go first.
      if (current) {
        try {
          await this.client.deleteWebhook(String(current.id));
        } catch (error) {
          this.logger.warn(
            `Could not delete stale webhook ${String(current.id)} for ${event}: ${describe(error)}`,
          );
        }
      }

      try {
        registrations.push(toRegistration(await this.client.createWebhook(event, targetUrl)));
      } catch (error) {
        // One unsupported event must not abort the whole registration.
        this.logger.warn(`Could not register webhook ${event}: ${describe(error)}`);
      }
    }

    return registrations;
  }

  async listWebhooks(): Promise<WebhookRegistration[]> {
    const hooks = await this.client.listWebhooks();
    return hooks.map(toRegistration);
  }

  async deleteWebhook(externalId: string): Promise<void> {
    await this.client.deleteWebhook(externalId);
  }
}

// --- Helpers ---------------------------------------------------------------

function toListQuery(params: ListParams): {
  request: PageRequest;
  query: NuvemshopListParams;
} {
  const page = Math.max(1, Math.floor(params.page) || 1);
  const perPage = Math.min(
    NUVEMSHOP_MAX_PER_PAGE,
    Math.max(1, Math.floor(params.perPage) || DEFAULT_PER_PAGE),
  );

  const query: NuvemshopListParams = { page, per_page: perPage };

  const since = params.updatedSince;
  if (since instanceof Date && !Number.isNaN(since.getTime())) {
    query.updated_at_min = since.toISOString();
  }

  return { request: { page, perPage }, query };
}

/**
 * The sync loop stops on `hasNextPage`, so it is computed from both signals we
 * have: the Link header and the reported total. Trusting only x-total-count
 * would truncate a sync whenever the platform under-reports it; the extra
 * `items.length > 0` guard is what guarantees the loop always terminates.
 */
function toPage<T>(
  items: T[],
  result: NuvemshopListResult<unknown>,
  request: PageRequest,
): Page<T> {
  const page = buildPage(items, result.total, request);
  return {
    ...page,
    hasNextPage: result.hasNextPage || (page.hasNextPage && items.length > 0),
  };
}

/**
 * `visibility` ALONE, never alongside `published`.
 *
 * The platform rejects a body carrying both: "Cannot send both published and
 * visibility. Use visibility only" (HTTP 422). Sending the pair made every
 * product save fail against a live store, so the three states are expressed
 * through the one field the platform asks for.
 */
function toVisibility(status: ProductWritePatch['status']): {
  visibility: NuvemshopVisibility;
} {
  if (status === 'ACTIVE') return { visibility: 'visible' };
  if (status === 'ARCHIVED') return { visibility: 'hidden' };
  return { visibility: 'unlisted' };
}

function toRegistration(hook: NuvemshopWebhook): WebhookRegistration {
  return {
    externalId: String(hook.id),
    event: hook.event,
    url: hook.url,
  };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
