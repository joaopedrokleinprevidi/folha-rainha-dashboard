import type { MonthKey } from '../../domain/finance/expenses';
import { resolveTimezone } from '../analytics/date-range';

/**
 * The bridge between a `YYYY-MM` key and the dates Prisma stores.
 *
 * `competenceMonth`, `startsOn`, `endsOn` and `paidOn` are all `@db.Date`
 * columns holding the FIRST day of the month at UTC midnight — a month is not a
 * point in time, and pinning it to one would make it drift with the timezone.
 */

/** The month a `@db.Date` column names. Null in, null out. */
export function toMonthKey(date: Date | null): MonthKey | null {
  return date ? date.toISOString().slice(0, 7) : null;
}

/** The first day of `month`, at UTC midnight. */
export function monthToDate(month: MonthKey): Date {
  return new Date(`${month}-01T00:00:00.000Z`);
}

/**
 * The month it is right now in the STORE's timezone.
 *
 * Read off the civil calendar rather than by converting an instant: for a store
 * ahead of UTC, midnight local on the 1st is still the previous month in UTC,
 * and slicing an ISO string would name the wrong month for the first hours of
 * every month. `en-CA` formats as `YYYY-MM`.
 */
export function currentMonth(timezone: string | null, now: Date = new Date()): MonthKey {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: resolveTimezone(timezone),
    year: 'numeric',
    month: '2-digit',
  }).format(now);
}

/** The civil day range of `month`, as `resolveDateRange`'s custom form wants it. */
export function monthBounds(month: MonthKey): { from: string; to: string } {
  const [year, index] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, index, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}
