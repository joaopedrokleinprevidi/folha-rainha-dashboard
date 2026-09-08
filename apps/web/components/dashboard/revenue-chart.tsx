'use client';

import { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { LineChart } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import {
  formatAxisDate,
  formatCurrency,
  formatCurrencyCompact,
  formatDate,
  formatNumber,
} from '@/lib/format';
import type { RevenueSeries } from '@/types/api';

type Granularity = RevenueSeries['granularity'];

interface ChartPoint {
  date: string;
  revenue: number;
  orders: number;
  previousDate: string | null;
  previousRevenue: number | null;
}

interface RevenueChartProps {
  series: RevenueSeries;
}

/**
 * Revenue over time, with the previous period drawn as a dashed line behind it.
 *
 * `previousPoints` is index-aligned with `points` by the API — same length,
 * same bucket size — so the two series can share a single x-axis and the
 * comparison actually means something.
 */
export function RevenueChart({ series }: RevenueChartProps) {
  const { granularity, points, previousPoints } = series;

  const data = useMemo<ChartPoint[]>(
    () =>
      points.map((point, index) => {
        const previous = previousPoints[index];
        return {
          date: point.date,
          revenue: point.revenue,
          orders: point.orders,
          previousDate: previous?.date ?? null,
          previousRevenue: previous?.revenue ?? null,
        };
      }),
    [points, previousPoints],
  );

  const hasRevenue = data.some((point) => point.revenue > 0);

  if (!hasRevenue) {
    return (
      <EmptyState
        className="h-[280px] justify-center py-0 sm:h-[320px]"
        icon={<LineChart aria-hidden />}
        title="Nenhuma venda neste período"
        description="Assim que um pedido for pago, o faturamento aparece aqui. Experimente ampliar o período."
      />
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span className="h-0.5 w-5 rounded-full bg-chart-1" aria-hidden />
          Período atual
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            className="w-5 border-t border-dashed border-muted-foreground/70"
            aria-hidden
          />
          Período anterior
        </span>
      </div>

      <div className="h-[280px] w-full sm:h-[320px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="revenue-area-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.32} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              vertical={false}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={24}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              tickFormatter={(value: string) => formatAxisDate(value, granularity)}
            />
            <YAxis
              width={76}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              tickFormatter={(value: number) => formatCurrencyCompact(value)}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
              content={<RevenueTooltip granularity={granularity} />}
            />

            <Line
              dataKey="previousRevenue"
              type="monotone"
              stroke="var(--muted-foreground)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              strokeOpacity={0.75}
              dot={false}
              activeDot={false}
              connectNulls
              isAnimationActive={false}
            />
            <Area
              dataKey="revenue"
              type="monotone"
              stroke="var(--chart-1)"
              strokeWidth={2}
              fill="url(#revenue-area-fill)"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)', fill: 'var(--chart-1)' }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

interface RevenueTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  granularity: Granularity;
}

function RevenueTooltip({ active, payload, granularity }: RevenueTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <div className="min-w-44 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-md">
      <p className="font-medium text-foreground">{bucketLabel(point.date, granularity)}</p>
      <dl className="mt-2 space-y-1">
        <div className="flex items-center justify-between gap-6">
          <dt className="text-muted-foreground">Faturamento</dt>
          <dd className="tabular font-medium text-foreground">
            {formatCurrency(point.revenue)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-6">
          <dt className="text-muted-foreground">Pedidos</dt>
          <dd className="tabular font-medium text-foreground">
            {formatNumber(point.orders)}
          </dd>
        </div>
        {point.previousRevenue === null ? null : (
          <div className="flex items-center justify-between gap-6 border-t pt-1.5">
            <dt className="text-muted-foreground">Período anterior</dt>
            <dd className="tabular text-muted-foreground">
              {formatCurrency(point.previousRevenue)}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** A week bucket reads better as "semana de 07/09" than as a bare date. */
function bucketLabel(date: string, granularity: Granularity): string {
  if (granularity === 'week') return `Semana de ${formatDate(date)}`;
  if (granularity === 'month') {
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return formatDate(date);
    const label = new Intl.DateTimeFormat('pt-BR', {
      month: 'long',
      year: 'numeric',
    }).format(parsed);
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return formatDate(date);
}
