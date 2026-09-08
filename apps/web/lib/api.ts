import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ApiError } from '@/types/api';

const API_URL = (process.env.API_URL ?? 'http://localhost:3333').replace(/\/$/, '');
const SESSION_COOKIE = 'folha_session';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(body?.message ?? `Request failed with status ${status}`);
    this.name = 'ApiRequestError';
  }
}

interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Seconds to cache. Omit for always-fresh (the default for a dashboard). */
  revalidate?: number;
}

/**
 * Server-side fetch against the NestJS API.
 *
 * The session cookie is httpOnly, so it has to be forwarded explicitly from
 * the incoming request — the browser is not the one making this call.
 * Only usable from Server Components, Server Actions and Route Handlers.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE)?.value;

  const { body, revalidate, headers, ...rest } = options;

  const response = await fetch(`${API_URL}/api${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: `Bearer ${session}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: revalidate === undefined ? 'no-store' : undefined,
    ...(revalidate === undefined ? {} : { next: { revalidate } }),
  });

  if (response.status === 401) {
    redirect('/login');
  }

  if (!response.ok) {
    let parsed: ApiError | null = null;
    try {
      parsed = (await response.json()) as ApiError;
    } catch {
      parsed = null;
    }
    throw new ApiRequestError(response.status, parsed);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * Same call, but returns null instead of throwing when the resource is absent
 * or the store has not been connected yet. Lets pages render an empty state
 * rather than an error boundary.
 */
export async function apiFetchOrNull<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T | null> {
  try {
    return await apiFetch<T>(path, options);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

export function buildQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const apiBaseUrl = API_URL;
