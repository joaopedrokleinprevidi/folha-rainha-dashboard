/**
 * Pagination primitives shared by the core and every adapter.
 *
 * Platforms disagree on how to paginate (Nuvemshop uses page/per_page, Shopify
 * uses opaque cursors). The core only ever asks for "a page of N results";
 * translating that into whatever the platform wants is the adapter's job.
 */

export interface PageRequest {
  page: number;
  perPage: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function normalizePageRequest(input?: Partial<PageRequest>): PageRequest {
  const page = Math.max(1, Math.floor(input?.page ?? 1));
  const requested = Math.floor(input?.perPage ?? DEFAULT_PAGE_SIZE);
  const perPage = Math.min(MAX_PAGE_SIZE, Math.max(1, requested));
  return { page, perPage };
}

export function buildPage<T>(
  items: T[],
  total: number,
  request: PageRequest,
): Page<T> {
  const totalPages = request.perPage > 0 ? Math.ceil(total / request.perPage) : 0;
  return {
    items,
    page: request.page,
    perPage: request.perPage,
    total,
    totalPages,
    hasNextPage: request.page < totalPages,
  };
}

/** Half-open interval [start, end). Every analytics query speaks this. */
export interface DateRange {
  start: Date;
  end: Date;
}
