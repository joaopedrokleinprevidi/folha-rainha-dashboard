'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

const SESSION_COOKIE = 'folha_session';

/**
 * Ends the session by dropping this app's cookie.
 *
 * The JWT itself is stateless, so there is nothing to revoke on the API side —
 * removing the cookie is what makes the next request unauthenticated, and the
 * middleware then keeps the browser on /login.
 */
export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
  redirect('/login');
}
