import { z } from 'zod';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '../../domain/ecommerce/types/pagination';
import type { OrderListItem } from '../orders/orders.schemas';

// --- Query parsing ---------------------------------------------------------

export const CUSTOMER_SORTS = [
  'spent_desc',
  'orders_desc',
  'recent',
  'name_asc',
] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

/** Sorts that depend on aggregates the database has to compute for us. */
export type CustomerAggregateSort = Exclude<CustomerSort, 'name_asc'>;

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** A cleared filter reaches the API as `?search=`; blank means absent. */
function param<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(emptyToUndefined, schema);
}

export const listCustomersQuerySchema = z.object({
  page: param(z.coerce.number().int().min(1).default(1)),
  perPage: param(
    z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  ),
  search: param(z.string().trim().min(1).max(120).optional()),
  sort: param(z.enum(CUSTOMER_SORTS).default('spent_desc')),
  storeId: param(z.string().trim().min(1).optional()),
});

export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;

export const customerScopeQuerySchema = z.object({
  storeId: param(z.string().trim().min(1).optional()),
});

export type CustomerScopeQuery = z.infer<typeof customerScopeQuerySchema>;

// --- Responses -------------------------------------------------------------
// Mirrors apps/web/types/api.ts exactly.

export interface CustomerListItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  ordersCount: number;
  totalSpent: number;
  averageOrderValue: number;
  lastOrderAt: string | null;
}

export interface CustomerDetail extends CustomerListItem {
  externalId: string;
  document: string | null;
  note: string | null;
  acceptsMarketing: boolean;
  firstOrderAt: string | null;
  createdAt: string;
  orders: OrderListItem[];
}
