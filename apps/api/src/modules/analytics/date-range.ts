import { BadRequestException } from '@nestjs/common';
import type { DateRange } from '../../domain/ecommerce/types/pagination';

/**
 * Every analytics window, resolved in the STORE's timezone.
 *
 * Why the manual offset maths instead of a date library: the only thing we
 * actually need is "when does a local calendar day start, expressed as a UTC
 * instant". `Intl.DateTimeFormat` already ships that knowledge in Node (it is
 * backed by the full IANA database, DST included), so we read the zone's
 * wall-clock reading of an instant and diff it against the instant itself to
 * recover the offset. That is a dozen lines and one source of truth, instead of
 * a new dependency plus a second copy of the timezone rules.
 *
 * Ranges are ALWAYS half-open: [start, end). The end is the first instant that
 * is no longer part of the window, which is what makes `>= start AND < end`
 * correct without any millisecond fiddling.
 */

export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export const DATE_RANGE_PRESETS = [
  'today',
  'yesterday',
  '7d',
  '30d',
  '90d',
  'month',
  'last_month',
  'year',
  'custom',
] as const;

export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number];

export const DEFAULT_DATE_RANGE_PRESET: DateRangePreset = '30d';

export const GRANULARITIES = ['day', 'week', 'month'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export interface DateRangeQuery {
  range?: DateRangePreset;
  /** Required when `range` is 'custom'. `YYYY-MM-DD` or a full ISO string. */
  from?: string;
  /** Required when `range` is 'custom'. Inclusive — the whole day counts. */
  to?: string;
}

/** A chart bucket: a local calendar day/week/month projected onto UTC instants. */
export interface DateBucket {
  /** Local calendar key, `YYYY-MM-DD`. Matches Postgres `to_char(date_trunc(...))`. */
  key: string;
  start: Date;
  end: Date;
}

/** A local calendar date, 1-indexed month, with no time and no zone attached. */
interface CivilDate {
  year: number;
  month: number;
  day: number;
}

// --- Timezone primitives ---------------------------------------------------

const formatterCache = new Map<string, Intl.DateTimeFormat>();
const timezoneValidity = new Map<string, boolean>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timezone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  formatterCache.set(timezone, formatter);
  return formatter;
}

/** Falls back to the store default rather than letting a bad value reach SQL. */
export function resolveTimezone(timezone?: string | null): string {
  const candidate = timezone?.trim();
  if (!candidate) return DEFAULT_TIMEZONE;

  let valid = timezoneValidity.get(candidate);
  if (valid === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: candidate });
      valid = true;
    } catch {
      valid = false;
    }
    timezoneValidity.set(candidate, valid);
  }

  return valid ? candidate : DEFAULT_TIMEZONE;
}

interface WallClock extends CivilDate {
  hour: number;
  minute: number;
  second: number;
}

/** What a clock in `timezone` reads at the given instant. */
function wallClockAt(timezone: string, at: Date): WallClock {
  const parts = formatterFor(timezone).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((candidate) => candidate.type === type);
    return part ? Number(part.value) : 0;
  };

  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

/**
 * Minutes the zone is ahead of UTC at `at` (-180 for America/São Paulo).
 * The instant is truncated to whole seconds because the wall clock above has
 * second resolution.
 */
function offsetMinutesAt(timezone: string, at: Date): number {
  const clock = wallClockAt(timezone, at);
  const readingAsUtc = Date.UTC(
    clock.year,
    clock.month - 1,
    clock.day,
    clock.hour,
    clock.minute,
    clock.second,
  );
  const instantInWholeSeconds = Math.floor(at.getTime() / 1000) * 1000;
  return (readingAsUtc - instantInWholeSeconds) / 60_000;
}

/** The local calendar date an instant falls on, in `timezone`. */
function civilAt(timezone: string, at: Date): CivilDate {
  const clock = wallClockAt(timezone, at);
  return { year: clock.year, month: clock.month, day: clock.day };
}

/**
 * The UTC instant of local midnight on `civil`.
 *
 * The offset depends on the instant we are looking for, so we guess with the
 * offset at the naive UTC reading and re-check once. A single correction is
 * enough for every real zone: DST shifts are at most an hour and never stack.
 */
function startOfCivilDay(timezone: string, civil: CivilDate): Date {
  const naive = Date.UTC(civil.year, civil.month - 1, civil.day, 0, 0, 0, 0);
  const firstGuess = offsetMinutesAt(timezone, new Date(naive));
  const candidate = naive - firstGuess * 60_000;
  const corrected = offsetMinutesAt(timezone, new Date(candidate));
  return new Date(corrected === firstGuess ? candidate : naive - corrected * 60_000);
}

function civilKey(civil: CivilDate): string {
  const month = String(civil.month).padStart(2, '0');
  const day = String(civil.day).padStart(2, '0');
  return `${civil.year}-${month}-${day}`;
}

function addDays(civil: CivilDate, days: number): CivilDate {
  const shifted = new Date(Date.UTC(civil.year, civil.month - 1, civil.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** Only ever called on month-truncated dates, so there is no day to clamp. */
function addMonths(civil: CivilDate, months: number): CivilDate {
  const shifted = new Date(Date.UTC(civil.year, civil.month - 1 + months, 1));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: 1,
  };
}

/** Monday-based, to match Postgres `date_trunc('week', ...)`. */
function startOfCivilWeek(civil: CivilDate): CivilDate {
  const weekday = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay();
  return addDays(civil, -((weekday + 6) % 7));
}

function truncateCivil(civil: CivilDate, granularity: Granularity): CivilDate {
  if (granularity === 'month') return { year: civil.year, month: civil.month, day: 1 };
  if (granularity === 'week') return startOfCivilWeek(civil);
  return civil;
}

function advanceCivil(
  civil: CivilDate,
  granularity: Granularity,
  steps: number,
): CivilDate {
  if (granularity === 'month') return addMonths(civil, steps);
  if (granularity === 'week') return addDays(civil, steps * 7);
  return addDays(civil, steps);
}

// --- Range resolution ------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseCivil(value: string, timezone: string, field: 'from' | 'to'): CivilDate {
  const trimmed = value.trim();

  if (ISO_DATE.test(trimmed)) {
    const [year, month, day] = trimmed.split('-').map(Number);
    return { year, month, day };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(
      `Data inválida em "${field}". Use o formato AAAA-MM-DD.`,
    );
  }
  return civilAt(timezone, parsed);
}

function isBefore(a: CivilDate, b: CivilDate): boolean {
  return civilKey(a) < civilKey(b);
}

/**
 * Turns a preset (or an explicit from/to pair) into a concrete half-open
 * interval of UTC instants, with the day boundaries taken in `timezone`.
 *
 * `now` exists so the presets can be exercised deterministically.
 */
export function resolveDateRange(
  query: DateRangeQuery,
  timezone?: string | null,
  now: Date = new Date(),
): DateRange {
  const zone = resolveTimezone(timezone);
  const today = civilAt(zone, now);
  const dayStart = (civil: CivilDate): Date => startOfCivilDay(zone, civil);
  const tomorrow = (): Date => dayStart(addDays(today, 1));

  switch (query.range ?? DEFAULT_DATE_RANGE_PRESET) {
    case 'today':
      return { start: dayStart(today), end: tomorrow() };

    case 'yesterday':
      return { start: dayStart(addDays(today, -1)), end: dayStart(today) };

    case '7d':
      return { start: dayStart(addDays(today, -6)), end: tomorrow() };

    case '30d':
      return { start: dayStart(addDays(today, -29)), end: tomorrow() };

    case '90d':
      return { start: dayStart(addDays(today, -89)), end: tomorrow() };

    case 'month':
      return {
        start: dayStart({ year: today.year, month: today.month, day: 1 }),
        end: tomorrow(),
      };

    case 'last_month': {
      const firstOfThisMonth: CivilDate = {
        year: today.year,
        month: today.month,
        day: 1,
      };
      return {
        start: dayStart(addMonths(firstOfThisMonth, -1)),
        end: dayStart(firstOfThisMonth),
      };
    }

    case 'year':
      return { start: dayStart({ year: today.year, month: 1, day: 1 }), end: tomorrow() };

    case 'custom': {
      if (!query.from || !query.to) {
        throw new BadRequestException(
          'Um período personalizado exige as datas inicial e final.',
        );
      }

      const first = parseCivil(query.from, zone, 'from');
      const second = parseCivil(query.to, zone, 'to');
      const [from, to] = isBefore(second, first) ? [second, first] : [first, second];

      // `to` is inclusive: the window ends at midnight of the following day.
      return { start: dayStart(from), end: dayStart(addDays(to, 1)) };
    }
  }
}

// --- Bucketing -------------------------------------------------------------

/** Whole days covered by the range, rounded — presets are always whole days. */
export function rangeLengthInDays(range: DateRange): number {
  return Math.max(
    1,
    Math.round((range.end.getTime() - range.start.getTime()) / 86_400_000),
  );
}

/** The granularity a chart of this range reads best at. */
export function pickGranularity(range: DateRange): Granularity {
  const days = rangeLengthInDays(range);
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

/** Runaway guard: a malformed range must never spin here forever. */
const MAX_BUCKETS = 2000;

function bucketAt(
  timezone: string,
  civil: CivilDate,
  granularity: Granularity,
): DateBucket {
  return {
    key: civilKey(civil),
    start: startOfCivilDay(timezone, civil),
    end: startOfCivilDay(timezone, advanceCivil(civil, granularity, 1)),
  };
}

/**
 * Every bucket touching the range, in order and with no gaps — including the
 * ones that will end up with zero revenue. A chart with holes in it is a bug.
 */
export function buildBuckets(
  range: DateRange,
  granularity: Granularity,
  timezone: string,
): DateBucket[] {
  const zone = resolveTimezone(timezone);
  let civil = truncateCivil(civilAt(zone, range.start), granularity);
  const buckets: DateBucket[] = [];

  while (buckets.length < MAX_BUCKETS) {
    const bucket = bucketAt(zone, civil, granularity);
    if (bucket.start.getTime() >= range.end.getTime()) break;
    buckets.push(bucket);
    civil = advanceCivil(civil, granularity, 1);
  }

  return buckets;
}

/**
 * The `count` buckets that sit immediately before `first`.
 *
 * This is how the comparison series is built: shifting by whole buckets rather
 * than by raw milliseconds keeps the two arrays the same length and index-
 * aligned, which is the only way a "vs. previous period" chart line means
 * anything for week and month granularity.
 */
export function bucketsBefore(
  first: DateBucket,
  count: number,
  granularity: Granularity,
  timezone: string,
): DateBucket[] {
  const zone = resolveTimezone(timezone);
  const firstCivil = civilAt(zone, first.start);
  const buckets: DateBucket[] = [];

  for (let index = count; index > 0; index -= 1) {
    buckets.push(bucketAt(zone, advanceCivil(firstCivil, granularity, -index), granularity));
  }

  return buckets;
}
