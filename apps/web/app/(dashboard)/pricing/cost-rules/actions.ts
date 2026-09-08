'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { CostRule, CreateCostRuleInput } from '@/types/api';

const PATH = '/pricing/cost-rules';

export type CostRuleActionResult = { ok: true } | { ok: false; message: string };

function isFrameworkControlFlow(error: unknown): boolean {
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
    return (
      error.body?.details?.[0]?.message ??
      error.body?.message ??
      'Não foi possível salvar a regra. Tente novamente.'
    );
  }
  return 'Não foi possível salvar a regra. Tente novamente.';
}

/** A rule changes what every sale costs, so the profit screens go stale too. */
function revalidateProfit(): void {
  for (const path of [PATH, '/pricing', '/finance', '/dashboard']) revalidatePath(path);
}

export async function createCostRule(
  input: CreateCostRuleInput,
): Promise<CostRuleActionResult> {
  try {
    await apiFetch<CostRule>('/pricing/cost-rules', { method: 'POST', body: input });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidateProfit();
  return { ok: true };
}

export async function removeCostRule(id: string): Promise<CostRuleActionResult> {
  try {
    await apiFetch<void>(`/pricing/cost-rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidateProfit();
  return { ok: true };
}
