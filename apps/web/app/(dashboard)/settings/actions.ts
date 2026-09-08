'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { StoreSummary, UpdateStoreInput } from '@/types/api';

export interface SettingsActionResult {
  ok: boolean;
  message: string;
}

/**
 * Saves the store preferences that the operator can edit.
 *
 * Everything else on the store comes from the platform and would be overwritten
 * by the next sync. These four are ours: they change how the dashboard reads
 * the same data, never the data itself.
 *
 * The whole form is sent on every save, so each field is validated here rather
 * than trusted from the browser — `type="number"` is a keyboard hint, not a
 * guarantee.
 */
export async function updateStoreSettings(
  _prevState: SettingsActionResult,
  formData: FormData,
): Promise<SettingsActionResult> {
  const storeId = String(formData.get('storeId') ?? '').trim();

  if (!storeId) {
    return { ok: false, message: 'Nenhuma loja selecionada.' };
  }

  const lowStockThreshold = parseInteger(formData.get('lowStockThreshold'), 0, 10_000);
  if (lowStockThreshold === null) {
    return {
      ok: false,
      message: 'Informe um número inteiro entre 0 e 10.000 para o alerta de estoque baixo.',
    };
  }

  const deadStockDays = parseInteger(formData.get('deadStockDays'), 1, 3650);
  if (deadStockDays === null) {
    return {
      ok: false,
      message: 'Informe um número inteiro entre 1 e 3.650 para os dias de estoque parado.',
    };
  }

  const goal = parseMoney(formData.get('monthlyRevenueGoal'), 100_000_000);
  if (goal === 'invalid') {
    return {
      ok: false,
      message: 'Informe um valor válido para a meta mensal, ou deixe o campo em branco.',
    };
  }

  const salary = parseMoney(formData.get('ownerMonthlySalary'), 100_000_000);
  if (salary === 'invalid') {
    return {
      ok: false,
      message: 'Informe um valor válido para o seu salário, ou deixe o campo em branco.',
    };
  }

  const body: UpdateStoreInput = {
    lowStockThreshold,
    deadStockDays,
    // A blank field is not zero, it is "não quero meta" — and the API reads
    // null as exactly that.
    monthlyRevenueGoal: goal,
    // Blank means "não defini", not zero — and the month's result says out loud
    // that it is pricing the owner's work at zero while it stays that way.
    ownerMonthlySalary: salary,
    // An unticked checkbox is simply absent from FormData; the form always
    // carries this field, so absence IS false.
    shippingIsPassThrough: formData.get('shippingIsPassThrough') !== null,
  };

  try {
    await apiFetch<StoreSummary>(`/stores/${encodeURIComponent(storeId)}`, {
      method: 'PATCH',
      body,
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: describeError(error, 'Não foi possível salvar as alterações.') };
  }

  revalidatePath('/settings');
  revalidatePath('/inventory');
  // The three new settings are read by these screens, not by Settings.
  revalidatePath('/dashboard');
  revalidatePath('/dead-stock');

  return { ok: true, message: 'Configurações da loja salvas.' };
}

/** A required whole number inside a range, or null when it is neither. */
function parseInteger(value: FormDataEntryValue | null, min: number, max: number): number | null {
  const raw = String(value ?? '').trim();
  if (raw === '') return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

/**
 * An optional amount in reais.
 *
 * `null` means the field was cleared, which is a legitimate answer here — the
 * store simply has no target. `'invalid'` is a third outcome so a typo cannot
 * be mistaken for someone deliberately clearing the goal.
 *
 * The number input hands over "1234.56", but a pasted value can arrive as
 * "1.234,56"; both are read, because being picky about a decimal comma is not
 * a lesson anyone needs from a settings page.
 */
function parseMoney(value: FormDataEntryValue | null, max: number): number | null | 'invalid' {
  const raw = String(value ?? '').trim();
  if (raw === '') return null;

  const normalised = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const parsed = Number(normalised);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) return 'invalid';

  // Zero is an empty target, not a goal of nothing.
  return parsed === 0 ? null : Math.round(parsed * 100) / 100;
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
