'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type {
  CapitalMovement,
  CreateCapitalInput,
  CreateExpenseInput,
  Expense,
} from '@/types/api';

const FINANCE_PATH = '/finance';

export type FinanceActionResult = { ok: true } | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível salvar. Tente novamente.';

function isFrameworkControlFlow(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}

/** The API writes its refusals for the operator; they are the useful part. */
function toMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? GENERIC_ERROR;
  }
  return GENERIC_ERROR;
}

/**
 * Every screen that reads the month's numbers goes stale when a spend changes —
 * the result, the pricing profit and the dashboard all read from the same data.
 */
function revalidateMoney(): void {
  for (const path of [FINANCE_PATH, '/pricing', '/dashboard']) revalidatePath(path);
}

export async function createExpense(
  input: CreateExpenseInput,
): Promise<FinanceActionResult> {
  try {
    await apiFetch<Expense[]>('/finance/expenses', { method: 'POST', body: input });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidateMoney();
  return { ok: true };
}

export async function removeExpense(id: string): Promise<FinanceActionResult> {
  try {
    await apiFetch<void>(`/finance/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidateMoney();
  return { ok: true };
}

export async function createCapital(
  input: CreateCapitalInput,
): Promise<FinanceActionResult> {
  try {
    await apiFetch<CapitalMovement>('/finance/capital', { method: 'POST', body: input });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidateMoney();
  return { ok: true };
}

export async function removeCapital(id: string): Promise<FinanceActionResult> {
  try {
    await apiFetch<void>(`/finance/capital/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidateMoney();
  return { ok: true };
}
