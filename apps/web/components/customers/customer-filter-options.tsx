/**
 * The vocabulary the /customers URL speaks. Shared by the Server Component
 * that reads searchParams and the client control that writes them, so an
 * unknown `?sort=` never reaches the API.
 */

export const CUSTOMER_SORTS = ['spent_desc', 'orders_desc', 'recent', 'name_asc'] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export const DEFAULT_CUSTOMER_SORT: CustomerSort = 'spent_desc';

export const CUSTOMER_SORT_LABELS: Record<CustomerSort, string> = {
  spent_desc: 'Maior gasto',
  orders_desc: 'Mais pedidos',
  recent: 'Mais recente',
  name_asc: 'Nome',
};

export function isCustomerSort(value: string | undefined): value is CustomerSort {
  return value !== undefined && (CUSTOMER_SORTS as readonly string[]).includes(value);
}
