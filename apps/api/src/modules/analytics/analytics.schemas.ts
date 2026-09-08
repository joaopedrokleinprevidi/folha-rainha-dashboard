import { z } from 'zod';
import {
  DATE_RANGE_PRESETS,
  DEFAULT_DATE_RANGE_PRESET,
  GRANULARITIES,
} from './date-range';

/**
 * Query validation for the analytics routes.
 *
 * Everything arrives as a string off the wire, so blanks are normalised to
 * `undefined` before anything else runs — `?range=` must behave like a missing
 * parameter rather than blowing up with a 422.
 */

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalText = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).optional(),
);

const optionalDate = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(new Date(value).getTime()),
      'Data inválida. Use o formato AAAA-MM-DD.',
    )
    .optional(),
);

const rangeShape = {
  range: z.preprocess(
    emptyToUndefined,
    z.enum(DATE_RANGE_PRESETS).default(DEFAULT_DATE_RANGE_PRESET),
  ),
  from: optionalDate,
  to: optionalDate,
  storeId: optionalText,
};

/** A custom window is meaningless without both ends of it. */
const requireCustomBounds = (
  value: { range: string; from?: string; to?: string },
  ctx: z.RefinementCtx,
): void => {
  if (value.range !== 'custom') return;

  if (!value.from) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Informe a data inicial do período personalizado.',
    });
  }
  if (!value.to) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'Informe a data final do período personalizado.',
    });
  }
};

export const analyticsRangeQuery = z
  .object({ ...rangeShape })
  .superRefine(requireCustomBounds);

export const revenueSeriesQuery = z
  .object({
    ...rangeShape,
    /** Absent means "pick the one that reads best for this range". */
    granularity: z.preprocess(emptyToUndefined, z.enum(GRANULARITIES).optional()),
  })
  .superRefine(requireCustomBounds);

export const topProductsQuery = z
  .object({
    ...rangeShape,
    limit: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).max(50).default(8),
    ),
  })
  .superRefine(requireCustomBounds);

export type AnalyticsRangeQuery = z.infer<typeof analyticsRangeQuery>;
export type RevenueSeriesQuery = z.infer<typeof revenueSeriesQuery>;
export type TopProductsQuery = z.infer<typeof topProductsQuery>;
