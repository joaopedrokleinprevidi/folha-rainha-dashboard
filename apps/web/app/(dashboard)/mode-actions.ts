'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

import { ApiRequestError, apiFetch, STORE_MODE_COOKIE, TRAINING_MODE } from '@/lib/api';

/**
 * Switching between the real store and the sandbox.
 *
 * The whole dashboard follows the cookie because `apiFetch` is the only way it
 * reaches the API — so flipping it here changes every screen at once, and
 * `revalidatePath('/', 'layout')` is what forces the already-rendered ones to
 * be thrown away instead of showing the other store's numbers.
 */
export async function setTrainingMode(enabled: boolean): Promise<void> {
  const cookieStore = await cookies();

  if (enabled) {
    cookieStore.set(STORE_MODE_COOKIE, TRAINING_MODE, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      // Deliberately a session cookie: closing the browser leaves training
      // mode, so nobody comes back tomorrow and mistakes the sandbox for
      // their shop.
    });
  } else {
    cookieStore.delete(STORE_MODE_COOKIE);
  }

  revalidatePath('/', 'layout');
}

export type ResetResult =
  | { ok: true; removed: number }
  | { ok: false; message: string };

/** Wipes what was created while playing. Refused on anything but the sandbox. */
export async function resetTraining(): Promise<ResetResult> {
  try {
    const summary = await apiFetch<{
      manualOrders: number;
      adjustments: number;
      expenses: number;
      capitalMovements: number;
      costRules: number;
    }>('/training/reset', { method: 'POST', body: {} });

    revalidatePath('/', 'layout');
    return {
      ok: true,
      removed:
        summary.manualOrders +
        summary.adjustments +
        summary.expenses +
        summary.capitalMovements +
        summary.costRules,
    };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'digest' in error &&
      typeof (error as { digest?: unknown }).digest === 'string' &&
      (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
    ) {
      throw error;
    }

    return {
      ok: false,
      message:
        error instanceof ApiRequestError
          ? (error.body?.message ?? 'Não foi possível zerar o modo treino.')
          : 'Não foi possível zerar o modo treino.',
    };
  }
}
