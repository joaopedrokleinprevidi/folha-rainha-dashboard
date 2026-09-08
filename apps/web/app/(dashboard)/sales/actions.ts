'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { CreateAdjustmentInput, OrderAdjustmentDto } from '@/types/api';

/**
 * Writes for lançamentos and for the per-order adjustments.
 *
 * Both live here rather than beside the order screen because both belong to the
 * sales module: an adjustment is a money line the platform never reported, and
 * deleting a manual sale is the only way to undo one.
 */

export type ActionResult = { ok: true } | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível concluir a operação. Tente novamente.';

/**
 * `apiFetch` calls `redirect('/login')` on a 401, and Next signals a redirect
 * by throwing. Swallowing that would turn an expired session into a silent
 * "erro ao salvar", so it is rethrown untouched.
 */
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
 * The API phrases its refusals for the operator — "O desconto (R$ 90,00) não
 * pode ser maior que o subtotal", the short-stock list, the 409 on a synced
 * order — so its message is shown as-is instead of being replaced by a generic
 * one. `details[0]` is where a zod field error lands.
 */
function toMessage(error: unknown, fallback = GENERIC_ERROR): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? fallback;
  }
  return fallback;
}

/** Everything a manual sale touched: money, stock, profit and the ledger. */
function revalidateSale(): void {
  revalidatePath('/sales');
  revalidatePath('/orders');
  revalidatePath('/inventory');
  revalidatePath('/products');
  revalidatePath('/customers');
  revalidatePath('/dashboard');
  revalidatePath('/pricing');
  revalidatePath('/partners');
}

/**
 * Removes a lançamento typed in by mistake.
 *
 * The API restores the stock the sale consumed inside the same transaction and
 * lets the items, the coupon link and the commissions cascade — which is why
 * this is a plain delete and not an "estornar" flow. A PLATFORM order comes
 * back as a 409 and its message is shown.
 */
export async function deleteManualSale(orderId: string): Promise<ActionResult> {
  try {
    await apiFetch<void>(`/sales/${encodeURIComponent(orderId)}`, { method: 'DELETE' });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error, 'Não foi possível excluir o lançamento.') };
  }

  revalidateSale();
  return { ok: true };
}

/**
 * Records a cost, a fee, a discount or an income the platform never saw.
 *
 * `amount` is always sent positive — the kind is what carries the direction,
 * and the profit engine is the only place that knows how to read it.
 */
export async function createAdjustment(
  orderId: string,
  input: CreateAdjustmentInput,
): Promise<ActionResult> {
  try {
    await apiFetch<OrderAdjustmentDto>(
      `/orders/${encodeURIComponent(orderId)}/adjustments`,
      { method: 'POST', body: input },
    );
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error, 'Não foi possível salvar o lançamento.') };
  }

  revalidateAdjustment(orderId, input.productId);
  return { ok: true };
}

export async function deleteAdjustment(
  adjustmentId: string,
  orderId: string,
  productId?: string | null,
): Promise<ActionResult> {
  try {
    await apiFetch<void>(`/adjustments/${encodeURIComponent(adjustmentId)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error, 'Não foi possível excluir o lançamento.') };
  }

  revalidateAdjustment(orderId, productId);
  return { ok: true };
}

/**
 * An adjustment moves the profit of one order, of the month, and of one
 * product's history — `netAdjustments()` is part of every profit figure the
 * pricing screens print.
 */
function revalidateAdjustment(orderId: string, productId?: string | null): void {
  revalidatePath(`/orders/${orderId}`);
  revalidatePath('/dashboard');
  revalidatePath('/pricing');
  if (productId) revalidatePath(`/products/${productId}`);
}
