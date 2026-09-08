/**
 * The periods the dashboard offers.
 *
 * The values are exactly the presets the analytics API accepts, so whatever is
 * in the URL can be forwarded to every `/analytics/*` call untouched — the
 * picker never has to translate between two vocabularies.
 */

export const DASHBOARD_RANGES = [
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

export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const DEFAULT_DASHBOARD_RANGE: DashboardRange = '30d';

export const RANGE_LABELS: Record<DashboardRange, string> = {
  today: 'Hoje',
  yesterday: 'Ontem',
  '7d': '7 dias',
  '30d': '30 dias',
  '90d': '90 dias',
  month: 'Mês atual',
  last_month: 'Mês passado',
  year: 'Ano',
  custom: 'Personalizado',
};

export const GRANULARITY_LABELS: Record<'day' | 'week' | 'month', string> = {
  day: 'Por dia',
  week: 'Por semana',
  month: 'Por mês',
};

/** Anything unrecognised in the URL falls back to the default window. */
export function parseDashboardRange(value: string | undefined | null): DashboardRange {
  return DASHBOARD_RANGES.includes(value as DashboardRange)
    ? (value as DashboardRange)
    : DEFAULT_DASHBOARD_RANGE;
}
