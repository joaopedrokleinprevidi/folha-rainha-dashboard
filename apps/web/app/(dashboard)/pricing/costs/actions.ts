'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';

/**
 * Bulk cost entry.
 *
 * Cost is OUR data — no storefront models it the way the profit engine needs —
 * so it is written locally and never pushed back to the platform.
 */

export interface CostEdit {
  variantId: string;
  /** Null clears the cost, which puts the variant back on the work list. */
  costPrice: number | null;
}

export interface SaveCostsResult {
  ok: boolean;
  message: string;
  updated: number;
}

/** Mirrors `MAX_COST_UPDATES` in the API's pricing schemas. */
const MAX_COST_UPDATES = 200;

const GENERIC_ERROR = 'Não foi possível salvar os custos. Tente novamente.';

export async function saveCosts(items: CostEdit[]): Promise<SaveCostsResult> {
  if (items.length === 0) {
    return { ok: false, message: 'Nenhuma alteração para salvar.', updated: 0 };
  }

  if (items.length > MAX_COST_UPDATES) {
    return {
      ok: false,
      message: `Salve no máximo ${MAX_COST_UPDATES} variações por vez.`,
      updated: 0,
    };
  }

  for (const item of items) {
    if (!item.variantId.trim()) {
      return { ok: false, message: 'Variação inválida na lista de alterações.', updated: 0 };
    }
    if (item.costPrice === null) continue;
    if (!Number.isFinite(item.costPrice) || item.costPrice < 0) {
      return {
        ok: false,
        message: 'Há um custo inválido na lista. Corrija os valores destacados.',
        updated: 0,
      };
    }
  }

  let updated = 0;

  try {
    const response = await apiFetch<{ updated: number }>('/pricing/costs', {
      method: 'PATCH',
      body: { items },
    });
    updated = response.updated;
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: describeError(error), updated: 0 };
  }

  revalidatePath('/pricing/costs');
  revalidatePath('/pricing');
  // Margins are printed on the product screens too, and dead stock values what
  // is sitting on the shelf by cost.
  revalidatePath('/products');
  revalidatePath('/dead-stock');
  revalidatePath('/restock');

  return { ok: true, message: 'Custos salvos.', updated };
}

/**
 * `redirect()` and `notFound()` signal by throwing. Swallowing those in a catch
 * would silently break the 401 handling inside `apiFetch`.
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

/** The API's own message beats a generic one — it names the offending row. */
function describeError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? GENERIC_ERROR;
  }
  return GENERIC_ERROR;
}
