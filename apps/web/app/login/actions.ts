'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import type { ApiError, LoginResponse } from '@/types/api';

const API_URL = (process.env.API_URL ?? 'http://localhost:3333').replace(/\/$/, '');
const SESSION_COOKIE = 'folha_session';
const SEVEN_DAYS_IN_SECONDS = 7 * 24 * 60 * 60;

/** Good enough to catch a typo before a round trip; the API validates for real. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface LoginState {
  error: string | null;
}

/**
 * Exchanges credentials for a JWT and stores it in this app's own httpOnly
 * cookie.
 *
 * `apiFetch` is deliberately not used here: it reads the session cookie to
 * authorise the call, and at this point there is no session yet.
 */
export async function login(_prevState: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '');
  const destination = safeInternalPath(formData.get('redirectTo'));

  if (!EMAIL_PATTERN.test(email)) return { error: 'Informe um e-mail válido.' };
  if (password.length === 0) return { error: 'Informe a senha.' };

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });
  } catch {
    return {
      error: 'Não foi possível falar com o servidor. Verifique a conexão e tente de novo.',
    };
  }

  if (!response.ok) {
    // The API already phrases this without revealing whether the e-mail exists.
    const body = (await response.json().catch(() => null)) as ApiError | null;
    return {
      error: body?.message ?? 'Não foi possível entrar. Confira os dados e tente novamente.',
    };
  }

  const data = (await response.json().catch(() => null)) as LoginResponse | null;
  if (!data?.token) {
    return { error: 'Resposta inesperada do servidor. Tente novamente em instantes.' };
  }

  const maxAge =
    typeof data.expiresInSeconds === 'number' && data.expiresInSeconds > 0
      ? Math.floor(data.expiresInSeconds)
      : SEVEN_DAYS_IN_SECONDS;

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge,
  });

  redirect(destination);
}

/**
 * Only same-origin paths are accepted, so `?next=` can never be turned into an
 * open redirect by someone crafting a login link.
 */
/**
 * Only ever returns a path on this origin.
 *
 * Checking for a leading "//" is not enough: browsers normalise a backslash to
 * a slash in the authority position, so `/\evil.com` is a protocol-relative URL
 * that would walk the user off-site straight after login. The rule below is the
 * safe one — the first character must be "/" and the second must be neither
 * "/" nor "\".
 */
export function safeInternalPath(value: FormDataEntryValue | null | undefined): string {
  const path = typeof value === 'string' ? value.trim() : '';
  if (!/^\/[^/\\]/.test(path)) return '/dashboard';
  if (path.startsWith('/login')) return '/dashboard';
  return path;
}
