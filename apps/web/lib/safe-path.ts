/**
 * Sanitises a post-login redirect so it can only ever point at this origin.
 *
 * Checking for a leading "//" is not enough: browsers normalise a backslash to
 * a slash in the authority position, so `/\evil.com` is a protocol-relative URL
 * that would walk the user off-site immediately after they authenticate. The
 * rule below is the safe one — the first character must be "/" and the second
 * must be neither "/" nor "\".
 *
 * It lives here rather than in the login Server Action file because a module
 * marked `'use server'` may only export async functions.
 */
export function safeInternalPath(value: FormDataEntryValue | null | undefined): string {
  const path = typeof value === 'string' ? value.trim() : '';
  if (!/^\/[^/\\]/.test(path)) return '/dashboard';
  if (path.startsWith('/login')) return '/dashboard';
  return path;
}
