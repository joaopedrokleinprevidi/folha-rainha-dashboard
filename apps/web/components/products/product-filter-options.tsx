import { PRODUCT_STATUS_LABELS, STOCK_LEVEL_LABELS } from '@/components/shared/status-badge';
import type { ProductStatus, StockLevel } from '@/types/api';

/**
 * Shared between the server page (which validates the URL) and the client
 * filter bar (which writes it). Kept in a module without `'use client'` so the
 * page can import the plain values — exports of a client module reach a Server
 * Component as references, not data.
 */

/** Radix Select forbids an empty item value, so "no filter" needs a sentinel. */
export const ALL_VALUE = 'all';

export const PRODUCT_SORTS = [
  'updated_desc',
  'name_asc',
  'name_desc',
  'price_asc',
  'price_desc',
] as const;

export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const DEFAULT_PRODUCT_SORT: ProductSort = 'updated_desc';

export const PRODUCT_SORT_LABELS: Record<ProductSort, string> = {
  updated_desc: 'Atualizados primeiro',
  name_asc: 'Nome (A–Z)',
  name_desc: 'Nome (Z–A)',
  price_asc: 'Menor preço',
  price_desc: 'Maior preço',
};

export const PRODUCT_STATUS_VALUES = [
  'ACTIVE',
  'DRAFT',
  'ARCHIVED',
] as const satisfies readonly ProductStatus[];

export const STOCK_LEVEL_VALUES = [
  'OUT_OF_STOCK',
  'LOW_STOCK',
  'IN_STOCK',
  'UNTRACKED',
] as const satisfies readonly StockLevel[];

export function parseProductStatus(value: string | undefined): ProductStatus | undefined {
  if (value && value in PRODUCT_STATUS_LABELS) return value as ProductStatus;
  return undefined;
}

export function parseStockLevel(value: string | undefined): StockLevel | undefined {
  if (value && value in STOCK_LEVEL_LABELS) return value as StockLevel;
  return undefined;
}

export function parseProductSort(value: string | undefined): ProductSort {
  const match = PRODUCT_SORTS.find((sort) => sort === value);
  return match ?? DEFAULT_PRODUCT_SORT;
}

export function parsePageParam(value: string | undefined): number {
  const page = Number(value);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.floor(page);
}

/** "R$ 89,90" for a single price, "R$ 79,90 – R$ 129,90" for a range. */
export function formatPriceRange(min: number, max: number, format: (value: number) => string): string {
  return min === max ? format(min) : `${format(min)} – ${format(max)}`;
}
