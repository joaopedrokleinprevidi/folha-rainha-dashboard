import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

import {
  EXPORT_FILTER_PARAMS,
  EXPORT_RESOURCES,
  isExportResource,
  type ExportResource,
} from '@/components/operations/operations-options';
import { apiBaseUrl } from '@/lib/api';

/**
 * The CSV bridge.
 *
 * The dashboard and the API live on different domains and the session cookie is
 * httpOnly, so the browser physically cannot ask the API for a file — only the
 * server can attach the token. A plain `<a href>` therefore points here, this
 * handler makes the authenticated call, and the body is streamed straight
 * through rather than buffered: an export is the one response in this app that
 * can run to megabytes.
 *
 * `Content-Type` and `Content-Disposition` are forwarded verbatim, so the
 * filename the API composed — dated in the store's timezone — is the filename
 * that lands in Downloads.
 */

/** Mirrors the API's own cookie name; see `proxy.ts`, which gates this route. */
const SESSION_COOKIE = 'folha_session';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ resource: string }> },
): Promise<Response> {
  const { resource } = await params;

  if (!isExportResource(resource)) {
    return plainText(
      `Exportação desconhecida. Use uma destas: ${EXPORT_RESOURCES.join(', ')}.`,
      404,
    );
  }

  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!session) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const upstream = await fetch(buildUpstreamUrl(resource, request.nextUrl.searchParams), {
    headers: { Authorization: `Bearer ${session}` },
    cache: 'no-store',
  });

  if (upstream.status === 401) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (!upstream.ok) {
    return plainText(await describeFailure(upstream), upstream.status);
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: new Headers({
      'Content-Type': upstream.headers.get('content-type') ?? 'text/csv; charset=utf-8',
      'Content-Disposition':
        upstream.headers.get('content-disposition') ?? `attachment; filename="${resource}.csv"`,
      'Cache-Control': 'no-store',
    }),
  });
}

/**
 * Only what this sheet's export query accepts travels onward. Forwarding the
 * whole query string would carry `page`, `search` and `sort` into a schema with
 * no place for them.
 */
function buildUpstreamUrl(resource: ExportResource, search: URLSearchParams): string {
  const forwarded = new URLSearchParams();
  for (const key of ['storeId', ...EXPORT_FILTER_PARAMS[resource]]) {
    const value = search.get(key)?.trim();
    if (value) forwarded.set(key, value);
  }
  const query = forwarded.toString();
  return `${apiBaseUrl}/api/operations/export/${resource}${query ? `?${query}` : ''}`;
}

/**
 * The failure arrives as JSON, but the browser is showing a download, not a
 * page — so it is unwrapped into one sentence the operator can act on.
 */
async function describeFailure(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === 'string' && body.message) return body.message;
  } catch {
    // An empty or non-JSON body is normal for a 5xx; fall through.
  }
  return 'Não foi possível gerar o arquivo agora. Tente novamente em alguns instantes.';
}

function plainText(message: string, status: number): NextResponse {
  return new NextResponse(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
