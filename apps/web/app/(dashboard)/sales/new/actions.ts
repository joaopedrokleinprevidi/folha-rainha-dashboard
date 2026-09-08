'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import type {
  CreateManualSaleInput,
  CustomerListItem,
  InventoryResponse,
  InventoryRow,
  OrderDetail,
  Paginated,
} from '@/types/api';

/**
 * The entry form is a client component, so every read it needs has to come back
 * through a Server Action: `apiFetch` reads the httpOnly session cookie and is
 * usable only on the server. That also means the catalog and customer lookups
 * below are authenticated exactly like every other call — the browser never
 * talks to the API directly.
 */

export type CreateSaleResult =
  | {
      ok: true;
      orderId: string;
      number: number;
      /**
       * The sale was registered but its stock decrement did not reach the
       * storefront. Naming the pieces matters: the next sync overwrites the
       * local decrement with the platform's number, so an unheeded warning
       * ends with the shelf silently back where it was.
       */
      warning?: string;
    }
  | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível registrar o lançamento. Tente novamente.';

/** How many suggestions a search box shows before the operator refines it. */
const SUGGESTION_LIMIT = 8;

function isFrameworkControlFlow(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK)/.test(
      (error as { digest: string }).digest,
    )
  );
}

/**
 * The API writes its refusals for the operator, and they are the useful part:
 * which variation is short and by how much, which figure exceeded which. Only
 * an unrecognised failure falls back to a generic sentence.
 */
function toMessage(error: unknown, fallback = GENERIC_ERROR): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? fallback;
  }
  return fallback;
}

/**
 * Registers the sale.
 *
 * Nothing about the money is sent: the server prices the lines, adds the
 * freight, subtracts the discount and decides the total. A total that travelled
 * over the wire is a number nobody can audit, and the running figures on the
 * form are labelled as provisional for exactly that reason.
 */
export async function createManualSale(
  input: CreateManualSaleInput,
): Promise<CreateSaleResult> {
  let order: OrderDetail;

  try {
    order = await apiFetch<OrderDetail>('/sales', { method: 'POST', body: input });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  // A lançamento moves stock, revenue, profit, the customer's history and —
  // when a coupon was used — a partner's commission ledger.
  revalidatePath('/sales');
  revalidatePath('/orders');
  revalidatePath(`/orders/${order.id}`);
  revalidatePath('/inventory');
  revalidatePath('/products');
  revalidatePath('/customers');
  revalidatePath('/dashboard');
  revalidatePath('/pricing');
  revalidatePath('/partners');

  return {
    ok: true,
    orderId: order.id,
    number: order.number,
    warning: order.warning,
  };
}

/**
 * Variations to sell, searched by product name, variation name or SKU.
 *
 * `/inventory` is the right source rather than `/products`: it answers per
 * VARIATION and already carries the price and the current stock, which is
 * exactly what the operator has to see before committing a quantity.
 */
export async function searchVariants(term: string): Promise<InventoryRow[]> {
  const search = term.trim();
  if (search.length < 2) return [];

  try {
    const data = await apiFetch<InventoryResponse>(
      `/inventory${buildQuery({ search, perPage: SUGGESTION_LIMIT })}`,
    );
    return data.items;
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    // A failed suggestion list must not break the form the operator is filling
    // in; the submit is what has to be reliable, and it reports its own errors.
    return [];
  }
}

/** Existing customers, so a repeat buyer does not become a second record. */
export async function searchCustomers(term: string): Promise<CustomerListItem[]> {
  const search = term.trim();
  if (search.length < 2) return [];

  try {
    const data = await apiFetch<Paginated<CustomerListItem>>(
      `/customers${buildQuery({ search, perPage: SUGGESTION_LIMIT })}`,
    );
    return data.items;
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return [];
  }
}
