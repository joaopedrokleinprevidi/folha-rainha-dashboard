import type { Metadata } from 'next';
import { Package, Receipt, ShoppingBag, Wallet } from 'lucide-react';

import { CustomersPanel } from '@/components/dashboard/customers-panel';
import { GoalProgress } from '@/components/dashboard/goal-progress';
import { InventoryAlerts } from '@/components/dashboard/inventory-alerts';
import {
  DEFAULT_DASHBOARD_RANGE,
  GRANULARITY_LABELS,
  RANGE_LABELS,
  parseDashboardRange,
} from '@/components/dashboard/range-options';
import { RangePicker } from '@/components/dashboard/range-picker';
import { RecentOrders } from '@/components/dashboard/recent-orders';
import { RevenueChart } from '@/components/dashboard/revenue-chart';
import { TopProducts } from '@/components/dashboard/top-products';
import { MetricCard } from '@/components/shared/metric-card';
import { PageHeader } from '@/components/shared/page-header';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { apiFetch, apiFetchOrNull, buildQuery } from '@/lib/api';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import type {
  AnalyticsOverview,
  CustomerAnalytics,
  GoalProgress as GoalProgressData,
  InventoryResponse,
  OrderListItem,
  Paginated,
  RevenueSeries,
  TopProduct,
} from '@/types/api';

export const metadata: Metadata = {
  title: 'Visão geral',
};

interface DashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const params = await searchParams;
  const requested = parseDashboardRange(single(params.range));
  const from = single(params.from);
  const to = single(params.to);

  // A custom window without both ends is not a window yet — falling back beats
  // handing the API a query it will reject and blanking the whole page.
  const range = requested === 'custom' && !(from && to) ? DEFAULT_DASHBOARD_RANGE : requested;
  const rangeParams =
    range === 'custom' ? { range, from, to } : { range };
  const rangeQuery = buildQuery(rangeParams);

  const [
    overview,
    revenue,
    topProducts,
    customers,
    recentOrders,
    outOfStock,
    lowStock,
    goal,
  ] = await Promise.all([
    apiFetch<AnalyticsOverview>(`/analytics/overview${rangeQuery}`),
    apiFetch<RevenueSeries>(`/analytics/revenue${rangeQuery}`),
    apiFetch<TopProduct[]>(
      `/analytics/top-products${buildQuery({ ...rangeParams, limit: 8 })}`,
    ),
    apiFetch<CustomerAnalytics>(`/analytics/customers${rangeQuery}`),
    apiFetchOrNull<Paginated<OrderListItem>>(
      `/orders${buildQuery({ perPage: 6, sort: 'placed_desc' })}`,
    ),
    apiFetchOrNull<InventoryResponse>(
      `/inventory${buildQuery({ level: 'OUT_OF_STOCK', perPage: 5 })}`,
    ),
    apiFetchOrNull<InventoryResponse>(
      `/inventory${buildQuery({ level: 'LOW_STOCK', perPage: 5 })}`,
    ),
    // Always the calendar month, never the picker's window: a target is a
    // month's target, and rebasing it on "7 dias" would print a fiction.
    apiFetchOrNull<GoalProgressData>('/operations/goal'),
  ]);

  return (
    <>
      <PageHeader title="Visão geral" description={describeRange(range, overview)}>
        <RangePicker range={range} from={from} to={to} />
      </PageHeader>

      {goal ? <GoalProgress progress={goal} /> : null}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Faturamento"
          value={formatCurrency(overview.revenue.value)}
          change={overview.revenue.changePercent}
          hint={overview.definitions.revenue}
          icon={<Wallet />}
          footnote={`antes ${formatCurrency(overview.revenue.previous)}`}
        />
        <MetricCard
          label="Pedidos"
          value={formatNumber(overview.orders.value)}
          change={overview.orders.changePercent}
          hint={overview.definitions.orders}
          icon={<ShoppingBag />}
          footnote={`antes ${formatNumber(overview.orders.previous)}`}
        />
        <MetricCard
          label="Ticket médio"
          value={formatCurrency(overview.averageOrderValue.value)}
          change={overview.averageOrderValue.changePercent}
          hint={overview.definitions.averageOrderValue}
          icon={<Receipt />}
          footnote={`antes ${formatCurrency(overview.averageOrderValue.previous)}`}
        />
        <MetricCard
          label="Produtos vendidos"
          value={formatNumber(overview.unitsSold.value)}
          change={overview.unitsSold.changePercent}
          hint={overview.definitions.unitsSold}
          icon={<Package />}
          footnote={`antes ${formatNumber(overview.unitsSold.previous)}`}
        />
      </section>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Faturamento no período</CardTitle>
          <CardDescription>
            {GRANULARITY_LABELS[revenue.granularity]} · comparado com{' '}
            {formatDate(overview.previousRange.start)} a{' '}
            {formatDate(inclusiveEnd(overview.previousRange.end))}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RevenueChart series={revenue} />
        </CardContent>
      </Card>

      {/* `[&>*]:min-w-0` is load-bearing: grid items default to min-width:auto,
          so a card holding a long product name refuses to shrink below its
          content and pushes the whole page sideways on a phone. */}
      <section className="mt-6 grid items-start gap-6 *:min-w-0 lg:grid-cols-2">
        <TopProducts products={topProducts} />
        <RecentOrders orders={recentOrders?.items ?? []} />
      </section>

      {/* `[&>*]:min-w-0` is load-bearing: grid items default to min-width:auto,
          so a card holding a long product name refuses to shrink below its
          content and pushes the whole page sideways on a phone. */}
      <section className="mt-6 grid items-start gap-6 *:min-w-0 lg:grid-cols-2">
        <InventoryAlerts
          outOfStock={outOfStock?.items ?? []}
          lowStock={lowStock?.items ?? []}
          outOfStockTotal={outOfStock?.summary.outOfStock ?? 0}
          lowStockTotal={lowStock?.summary.lowStock ?? 0}
          lowStockThreshold={lowStock?.lowStockThreshold ?? outOfStock?.lowStockThreshold ?? null}
        />
        <CustomersPanel analytics={customers} definitions={overview.definitions} />
      </section>
    </>
  );
}

/** Repeated query params arrive as arrays; only the first one is meaningful. */
function single(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Analytics ranges are half-open — the end is midnight of the following day —
 * so the label has to step back one day to name the last day included.
 */
function inclusiveEnd(end: string): Date {
  return new Date(new Date(end).getTime() - 86_400_000);
}

function describeRange(range: string, overview: AnalyticsOverview): string {
  const label = RANGE_LABELS[range as keyof typeof RANGE_LABELS] ?? RANGE_LABELS['30d'];
  const start = formatDate(overview.range.start);
  const end = formatDate(inclusiveEnd(overview.range.end));
  const window = start === end ? start : `${start} a ${end}`;
  return `${label} · ${window}`;
}
