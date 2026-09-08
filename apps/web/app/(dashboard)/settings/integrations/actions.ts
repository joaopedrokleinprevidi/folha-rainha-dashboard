'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import type { IntegrationStatus } from '@/types/api';

const INTEGRATIONS_PATH = '/settings/integrations';

export interface IntegrationActionResult {
  ok: boolean;
  message: string;
}

/**
 * Starts the Nuvemshop OAuth dance.
 *
 * The API mints the state and hands back the authorization URL; the browser is
 * then sent to Nuvemshop, which returns to the API callback and finally bounces
 * back here with `?connected=1` or `?error=<code>`.
 */
export async function connectNuvemshop(): Promise<IntegrationActionResult> {
  let authorizationUrl: string;

  try {
    const result = await apiFetch<{ authorizationUrl: string }>(
      '/integrations/nuvemshop/connect',
      { method: 'POST', body: { redirectTo: INTEGRATIONS_PATH } },
    );
    authorizationUrl = result.authorizationUrl;
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return {
      ok: false,
      message: describeError(
        error,
        'Não foi possível iniciar a conexão com a Nuvemshop. Tente novamente.',
      ),
    };
  }

  // Outside the try: redirect() signals by throwing.
  redirect(authorizationUrl);
}

/**
 * Runs a sync and waits for it. A run already in flight comes back as a 409.
 *
 * It used to answer "iniciada, os dados aparecem conforme forem chegando" — a
 * promise the deployment could not keep. The API is serverless, so the work
 * started after a 202 died with the response; the pull now happens inside the
 * request and this returns what actually happened.
 */
export async function syncNuvemshop(storeId?: string | null): Promise<IntegrationActionResult> {
  let run: { syncRunId: string; status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'RUNNING' };

  try {
    run = await apiFetch<typeof run>('/integrations/nuvemshop/sync', {
      method: 'POST',
      body: storeId ? { storeId } : {},
    });
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;

    if (error instanceof ApiRequestError && error.status === 409) {
      revalidatePath(INTEGRATIONS_PATH);
      return {
        ok: false,
        message: error.message || 'Já existe uma sincronização em andamento. Aguarde ela terminar.',
      };
    }

    return {
      ok: false,
      message: describeError(error, 'Não foi possível iniciar a sincronização.'),
    };
  }

  // Every screen that reads synced data is now stale, not just this one.
  for (const path of [
    INTEGRATIONS_PATH,
    '/dashboard',
    '/products',
    '/orders',
    '/customers',
    '/inventory',
    '/pricing',
  ]) {
    revalidatePath(path);
  }

  if (run.status === 'SUCCESS') {
    return { ok: true, message: 'Sincronização concluída.' };
  }
  if (run.status === 'PARTIAL') {
    return {
      ok: true,
      message:
        'Sincronização concluída, mas parte dos dados falhou. Veja o histórico abaixo.',
    };
  }
  return {
    ok: false,
    message: 'A sincronização falhou. Veja o motivo no histórico abaixo.',
  };
}

/** Removes the credentials. Everything already synced stays in the database. */
export async function disconnectNuvemshop(
  storeId?: string | null,
): Promise<IntegrationActionResult> {
  try {
    await apiFetch<IntegrationStatus[]>(
      `/integrations/nuvemshop${buildQuery({ storeId: storeId ?? undefined })}`,
      { method: 'DELETE' },
    );
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return { ok: false, message: describeError(error, 'Não foi possível desconectar a loja.') };
  }

  revalidatePath(INTEGRATIONS_PATH);
  revalidatePath('/dashboard');
  return { ok: true, message: 'Nuvemshop desconectada. Os dados já sincronizados foram mantidos.' };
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
