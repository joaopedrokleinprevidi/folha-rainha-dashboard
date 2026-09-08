import { Logger } from '@nestjs/common';
import {
  LINK_HEADER,
  MAX_RETRY_ATTEMPTS,
  MAX_RETRY_DELAY_MS,
  MIN_REQUEST_SPACING_MS,
  NUVEMSHOP_API_BASE_URL,
  NUVEMSHOP_DEFAULT_API_VERSION,
  NUVEMSHOP_PLATFORM_DEFAULT_PER_PAGE,
  RATE_LIMIT_HEADERS,
  REQUEST_TIMEOUT_MS,
  RETRY_BASE_DELAY_MS,
  TOTAL_COUNT_HEADER,
} from './nuvemshop.constants';
import {
  NuvemshopCoupon,
  NuvemshopCustomer,
  NuvemshopListParams,
  NuvemshopOrder,
  NuvemshopProduct,
  NuvemshopProductUpdateBody,
  NuvemshopQueryValue,
  NuvemshopStore,
  NuvemshopVariant,
  NuvemshopVariantUpdateBody,
  NuvemshopWebhook,
} from './nuvemshop.types';

export interface NuvemshopClientConfig {
  /** The platform store id (OAuth returns it as `user_id`). */
  storeId: string;
  accessToken: string;
  apiVersion?: string;
  userAgent: string;
}

export interface NuvemshopListResult<T> {
  items: T[];
  /** From x-total-count, or derived from the Link header when absent. */
  total: number;
  /** True when the Link header advertises a `next` relation. */
  hasNextPage: boolean;
}

/** Anything the platform answered that is not a 2xx. */
export class NuvemshopApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown = null,
    readonly path?: string,
  ) {
    super(message);
    this.name = 'NuvemshopApiError';
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /** 401 means the merchant revoked the app; the connection must be marked. */
  get isUnauthorized(): boolean {
    return this.status === 401 || this.status === 403;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, NuvemshopQueryValue>;
  body?: unknown;
}

interface RawResponse<T> {
  data: T;
  status: number;
  headers: Headers;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * HTTP client for one connected store.
 *
 * A plain class rather than a Nest provider on purpose: it is constructed per
 * store from decrypted credentials, so it cannot be a singleton. The request
 * queue below is per instance, which is exactly the granularity the platform
 * rate limits at.
 */
export class NuvemshopClient {
  private readonly logger = new Logger(NuvemshopClient.name);
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  /**
   * Leaky bucket compliance. Requests are serialised through this chain and
   * spaced by MIN_REQUEST_SPACING_MS, which drains at the 2 req/s refill rate,
   * so a full sync never trips the limit in the first place.
   */
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(private readonly config: NuvemshopClientConfig) {
    const version = config.apiVersion || NUVEMSHOP_DEFAULT_API_VERSION;
    this.baseUrl = `${NUVEMSHOP_API_BASE_URL}/${version}/${config.storeId}`;
    this.headers = {
      Authorization: `Bearer ${config.accessToken}`,
      // Older API versions only read this legacy header. Sending both is
      // harmless and keeps us working across every documented version.
      Authentication: `bearer ${config.accessToken}`,
      'User-Agent': config.userAgent,
      Accept: 'application/json',
    };
  }

  get storeId(): string {
    return this.config.storeId;
  }

  // --- Store ---------------------------------------------------------------

  async getStore(): Promise<NuvemshopStore> {
    const { data } = await this.request<NuvemshopStore>('/store');
    return data;
  }

  // --- Products ------------------------------------------------------------

  async listProducts(
    params: NuvemshopListParams = {},
  ): Promise<NuvemshopListResult<NuvemshopProduct>> {
    return this.requestList<NuvemshopProduct>('/products', params);
  }

  async getProduct(id: string): Promise<NuvemshopProduct | null> {
    return this.getOrNull<NuvemshopProduct>(`/products/${encodeURIComponent(id)}`);
  }

  async updateProduct(
    id: string,
    body: NuvemshopProductUpdateBody,
  ): Promise<NuvemshopProduct> {
    const response = await this.request<NuvemshopProduct>(
      `/products/${encodeURIComponent(id)}`,
      { method: 'PUT', body },
    );
    return response.data;
  }

  async updateVariant(
    productId: string,
    variantId: string,
    body: NuvemshopVariantUpdateBody,
  ): Promise<NuvemshopVariant> {
    const path = `/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(
      variantId,
    )}`;
    const response = await this.request<NuvemshopVariant>(path, {
      method: 'PUT',
      body,
    });
    return response.data;
  }

  // --- Orders --------------------------------------------------------------

  async listOrders(
    params: NuvemshopListParams = {},
  ): Promise<NuvemshopListResult<NuvemshopOrder>> {
    return this.requestList<NuvemshopOrder>('/orders', params);
  }

  async getOrder(id: string): Promise<NuvemshopOrder | null> {
    return this.getOrNull<NuvemshopOrder>(`/orders/${encodeURIComponent(id)}`);
  }

  // --- Customers -----------------------------------------------------------

  async listCustomers(
    params: NuvemshopListParams = {},
  ): Promise<NuvemshopListResult<NuvemshopCustomer>> {
    return this.requestList<NuvemshopCustomer>('/customers', params);
  }

  async getCustomer(id: string): Promise<NuvemshopCustomer | null> {
    return this.getOrNull<NuvemshopCustomer>(`/customers/${encodeURIComponent(id)}`);
  }

  // --- Coupons -------------------------------------------------------------

  async listCoupons(
    params: NuvemshopListParams = {},
  ): Promise<NuvemshopListResult<NuvemshopCoupon>> {
    return this.requestList<NuvemshopCoupon>('/coupons', params);
  }

  async getCoupon(id: string): Promise<NuvemshopCoupon | null> {
    return this.getOrNull<NuvemshopCoupon>(`/coupons/${encodeURIComponent(id)}`);
  }

  // --- Webhooks ------------------------------------------------------------

  async listWebhooks(): Promise<NuvemshopWebhook[]> {
    const { data } = await this.request<NuvemshopWebhook[]>('/webhooks', {
      query: { per_page: 200 },
    });
    return Array.isArray(data) ? data : [];
  }

  async createWebhook(event: string, url: string): Promise<NuvemshopWebhook> {
    const { data } = await this.request<NuvemshopWebhook>('/webhooks', {
      method: 'POST',
      body: { event, url },
    });
    return data;
  }

  async deleteWebhook(id: string): Promise<void> {
    await this.request<unknown>(`/webhooks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  // --- Plumbing ------------------------------------------------------------

  private async getOrNull<T>(path: string): Promise<T | null> {
    try {
      const { data } = await this.request<T>(path);
      return data;
    } catch (error) {
      if (error instanceof NuvemshopApiError && error.isNotFound) return null;
      throw error;
    }
  }

  private async requestList<T>(
    path: string,
    params: NuvemshopListParams,
  ): Promise<NuvemshopListResult<T>> {
    const response = await this.request<T[]>(path, { query: params });
    const items = Array.isArray(response.data) ? response.data : [];

    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const perPage =
      Math.max(1, Number(params.per_page ?? NUVEMSHOP_PLATFORM_DEFAULT_PER_PAGE) || 1);

    const hasNextPage = hasNextLink(response.headers.get(LINK_HEADER));
    const reported = parseHeaderCount(response.headers.get(TOTAL_COUNT_HEADER));

    // Without x-total-count we derive a total that at least keeps pagination
    // honest about whether another page exists.
    const derived = hasNextPage
      ? page * perPage + 1
      : (page - 1) * perPage + items.length;

    return { items, total: reported ?? derived, hasNextPage };
  }

  private async request<T>(
    path: string,
    options: RequestOptions = {},
  ): Promise<RawResponse<T>> {
    const url = this.buildUrl(path, options.query);
    const method = options.method ?? 'GET';

    const headers: Record<string, string> = { ...this.headers };
    let body: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      body = JSON.stringify(options.body);
    }

    let lastError: unknown = null;

    for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt += 1) {
      let response: Response;

      try {
        response = await this.enqueue(() =>
          fetch(url, {
            method,
            headers,
            body,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          }),
        );
      } catch (error) {
        // Network failure or timeout: worth another try, the store may just
        // have blinked.
        lastError = error;
        if (attempt < MAX_RETRY_ATTEMPTS) {
          await sleep(backoffDelay(attempt));
          continue;
        }
        const message = error instanceof Error ? error.message : String(error);
        throw new NuvemshopApiError(0, `Falha de rede ao chamar a Nuvemshop: ${message}`, null, path);
      }

      if (response.ok) {
        return {
          data: (await parseBody(response)) as T,
          status: response.status,
          headers: response.headers,
        };
      }

      const isRetryable = response.status === 429 || response.status >= 500;
      if (isRetryable && attempt < MAX_RETRY_ATTEMPTS) {
        const delay = retryDelayFor(response, attempt);
        this.logger.warn(
          `${method} ${path} -> ${response.status}; retrying in ${delay}ms (attempt ${attempt + 1}/${MAX_RETRY_ATTEMPTS})`,
        );
        await sleep(delay);
        continue;
      }

      const errorBody = await parseBody(response);
      throw new NuvemshopApiError(
        response.status,
        `Nuvemshop respondeu ${response.status} em ${method} ${path}: ${describeError(errorBody)}`,
        errorBody,
        path,
      );
    }

    // Unreachable: the loop either returns or throws.
    throw new NuvemshopApiError(
      0,
      `Falha ao chamar a Nuvemshop em ${method} ${path}`,
      lastError,
      path,
    );
  }

  private buildUrl(
    path: string,
    query?: Record<string, NuvemshopQueryValue>,
  ): string {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === '') continue;
        url.searchParams.set(key, value instanceof Date ? value.toISOString() : String(value));
      }
    }
    return url.toString();
  }

  /**
   * Serialises every HTTP call of this client and keeps at least
   * MIN_REQUEST_SPACING_MS between two of them.
   */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      const wait = MIN_REQUEST_SPACING_MS - (Date.now() - this.lastRequestAt);
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();
      return task();
    });

    // The queue itself must never reject, or one failure would poison every
    // subsequent request on this client.
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );

    return result;
  }
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** 400 -> { error: "..." }; 422 -> { field: ["message"] }. */
function describeError(body: unknown): string {
  if (!body) return 'sem corpo';
  if (typeof body === 'string') return body.slice(0, 300);
  if (typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.error === 'string') return record.error;
    if (typeof record.message === 'string') return record.message;
    const parts = Object.entries(record).map(([field, messages]) => {
      const detail = Array.isArray(messages) ? messages.join(', ') : String(messages);
      return `${field}: ${detail}`;
    });
    if (parts.length) return parts.join('; ').slice(0, 300);
  }
  return 'resposta inesperada';
}

function backoffDelay(attempt: number): number {
  return Math.min(MAX_RETRY_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** attempt);
}

/** Honours x-rate-limit-reset (milliseconds) when the platform sends it. */
function retryDelayFor(response: Response, attempt: number): number {
  const reset = Number(response.headers.get(RATE_LIMIT_HEADERS.reset));
  if (Number.isFinite(reset) && reset > 0) {
    return Math.min(MAX_RETRY_DELAY_MS, reset + 100);
  }
  return backoffDelay(attempt);
}

function parseHeaderCount(value: string | null): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : null;
}

/** `Link: <url>; rel="next", <url>; rel="last"` */
function hasNextLink(header: string | null): boolean {
  if (!header) return false;
  return /rel\s*=\s*"?next"?/i.test(header);
}
