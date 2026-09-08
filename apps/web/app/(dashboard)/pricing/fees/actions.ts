'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { PaymentFeeRuleDto, PaymentFeeRuleInput } from '@/types/api';

/**
 * The acquirer's price list.
 *
 * No storefront API exposes what the processor kept out of a sale, so these
 * rules are typed in by the operator and are the only reason the profit screen
 * can show a payment fee at all. They are ours: nothing here is ever pushed
 * back to a platform.
 */

export interface FeeRuleActionResult {
  ok: boolean;
  message: string;
}

const GENERIC_ERROR = 'Não foi possível salvar a regra. Tente novamente.';

export async function createFeeRule(
  input: PaymentFeeRuleInput,
): Promise<FeeRuleActionResult> {
  try {
    await apiFetch<PaymentFeeRuleDto>('/pricing/fee-rules', {
      method: 'POST',
      body: input,
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: describeError(error, GENERIC_ERROR) };
  }

  revalidateFees();
  return { ok: true, message: 'Regra de taxa criada.' };
}

export async function updateFeeRule(
  id: string,
  input: PaymentFeeRuleInput,
): Promise<FeeRuleActionResult> {
  if (!id.trim()) return { ok: false, message: 'Regra inválida.' };

  try {
    await apiFetch<PaymentFeeRuleDto>(`/pricing/fee-rules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: describeError(error, GENERIC_ERROR) };
  }

  revalidateFees();
  return { ok: true, message: 'Regra de taxa atualizada.' };
}

export async function deleteFeeRule(id: string): Promise<FeeRuleActionResult> {
  if (!id.trim()) return { ok: false, message: 'Regra inválida.' };

  try {
    await apiFetch<void>(`/pricing/fee-rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return {
      ok: false,
      message: describeError(error, 'Não foi possível excluir a regra. Tente novamente.'),
    };
  }

  revalidateFees();
  return { ok: true, message: 'Regra de taxa excluída.' };
}

/**
 * Seeds the market averages for a Brazilian store. The API only writes them
 * when the store has no rules at all, so a second click can never duplicate
 * what the operator already corrected.
 */
export async function seedBrazilFeeRules(): Promise<FeeRuleActionResult> {
  let created = 0;

  try {
    const rules = await apiFetch<PaymentFeeRuleDto[]>('/pricing/fee-rules/seed-brazil', {
      method: 'POST',
    });
    created = rules.length;
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return {
      ok: false,
      message: describeError(error, 'Não foi possível criar as taxas padrão.'),
    };
  }

  revalidateFees();
  return {
    ok: true,
    message: `${created} regras criadas. São estimativas de mercado — confirme cada uma no extrato do seu adquirente.`,
  };
}

/** A fee rule changes every profit number, so both screens go stale with it. */
function revalidateFees(): void {
  revalidatePath('/pricing/fees');
  revalidatePath('/pricing');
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

/** The API's field-level message names what is wrong; prefer it. */
function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? fallback;
  }
  return fallback;
}
