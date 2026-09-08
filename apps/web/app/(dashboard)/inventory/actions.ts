'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { InventoryRow } from '@/types/api';

export type ActionResult = { ok: true } | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível atualizar o estoque. Tente novamente.';

/** A 401 makes `apiFetch` redirect, and Next signals redirects by throwing. */
function isRedirectError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}

function toMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? GENERIC_ERROR;
  }
  return GENERIC_ERROR;
}

export async function updateStock(
  variantId: string,
  stock: number,
  productId?: string,
): Promise<ActionResult> {
  if (!Number.isInteger(stock) || stock < 0) {
    return { ok: false, message: 'O estoque precisa ser um número inteiro igual ou maior que zero.' };
  }

  try {
    await apiFetch<InventoryRow>(`/inventory/${encodeURIComponent(variantId)}`, {
      method: 'PATCH',
      body: { stock },
    });
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidatePath('/inventory');
  revalidatePath('/products');
  if (productId) revalidatePath(`/products/${productId}`);
  return { ok: true };
}
