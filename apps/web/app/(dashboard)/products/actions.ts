'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { ProductDetail, UpdateProductInput, UpdateVariantInput } from '@/types/api';

/**
 * `warning` carries the one outcome that is neither success nor failure: the
 * store accepted the change but we could not read back what it now holds. The
 * edit IS live on the storefront, so the screen must not say it failed — and
 * must not say a plain "salvo" either.
 */
export type ActionResult =
  | { ok: true; warning?: string }
  | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível salvar as alterações. Tente novamente.';

/**
 * `apiFetch` calls `redirect('/login')` on a 401, and Next signals a redirect
 * by throwing. Swallowing it would turn a expired session into a silent
 * "erro ao salvar", so it is rethrown untouched.
 */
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

export async function updateProduct(
  productId: string,
  input: UpdateProductInput,
): Promise<ActionResult> {
  let detail: ProductDetail;
  try {
    detail = await apiFetch<ProductDetail>(
      `/products/${encodeURIComponent(productId)}`,
      { method: 'PATCH', body: input },
    );
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidatePath('/products');
  revalidatePath(`/products/${productId}`);
  return { ok: true, warning: detail.warning };
}

export async function updateVariant(
  productId: string,
  variantId: string,
  input: UpdateVariantInput,
): Promise<ActionResult> {
  let detail: ProductDetail;
  try {
    detail = await apiFetch<ProductDetail>(
      `/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`,
      { method: 'PATCH', body: input },
    );
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidatePath('/products');
  revalidatePath(`/products/${productId}`);
  // Price and stock both feed the inventory read model.
  revalidatePath('/inventory');
  return { ok: true, warning: detail.warning };
}
