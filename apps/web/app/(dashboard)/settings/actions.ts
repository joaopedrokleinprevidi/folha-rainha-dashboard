'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { StoreSummary } from '@/types/api';

export interface SettingsActionResult {
  ok: boolean;
  message: string;
}

/**
 * Saves the store preferences that the operator can edit.
 *
 * Only `lowStockThreshold` is writable today — everything else on the store
 * comes from the platform and would be overwritten by the next sync.
 */
export async function updateStoreSettings(
  _prevState: SettingsActionResult,
  formData: FormData,
): Promise<SettingsActionResult> {
  const storeId = String(formData.get('storeId') ?? '').trim();
  const rawThreshold = String(formData.get('lowStockThreshold') ?? '').trim();

  if (!storeId) {
    return { ok: false, message: 'Nenhuma loja selecionada.' };
  }

  const lowStockThreshold = Number(rawThreshold);
  if (
    rawThreshold === '' ||
    !Number.isInteger(lowStockThreshold) ||
    lowStockThreshold < 0 ||
    lowStockThreshold > 10_000
  ) {
    return {
      ok: false,
      message: 'Informe um número inteiro entre 0 e 10.000 para o alerta de estoque baixo.',
    };
  }

  try {
    await apiFetch<StoreSummary>(`/stores/${encodeURIComponent(storeId)}`, {
      method: 'PATCH',
      body: { lowStockThreshold },
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: describeError(error, 'Não foi possível salvar as alterações.') };
  }

  revalidatePath('/settings');
  revalidatePath('/inventory');

  return { ok: true, message: 'Configurações da loja salvas.' };
}

/**
 * `redirect()` and `notFound()` signal by throwing. Swallowing those in a
 * catch would silently break the 401 handling inside `apiFetch`.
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

function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) return error.message || fallback;
  return fallback;
}
