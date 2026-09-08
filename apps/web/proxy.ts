import { NextResponse, type NextRequest } from 'next/server';

/**
 * Session gate.
 *
 * The dashboard and the API live on different domains, so the browser holds a
 * cookie issued by *this* app that carries the API's JWT. This only checks that
 * the cookie is there — verifying the token is the API's job, and doing it here
 * would mean shipping the signing secret to the edge.
 *
 * Next.js 16 renamed the `middleware` file convention to `proxy`.
 */
const SESSION_COOKIE = 'folha_session';
const LOGIN_PATH = '/login';
const HOME_PATH = '/dashboard';

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);
  const isLoginRoute = pathname === LOGIN_PATH;

  if (!hasSession && !isLoginRoute) {
    const url = request.nextUrl.clone();
    url.pathname = LOGIN_PATH;
    url.search = '';
    // Remembered so the operator lands back where they were headed.
    if (pathname !== '/') url.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  if (hasSession && isLoginRoute) {
    const url = request.nextUrl.clone();
    url.pathname = HOME_PATH;
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  /** Everything except Next internals, the favicon and anything with a file extension. */
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.[^/]+$).*)'],
};
