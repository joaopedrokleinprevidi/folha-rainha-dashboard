import { MetricCard } from '@/components/shared/metric-card';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * The real layout with the numbers removed — same grid, same card heights — so
 * nothing jumps when the data lands.
 */
export default function DashboardLoading() {
  return (
    <>
      <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-8 w-[170px]" />
      </div>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Faturamento" value="" loading />
        <MetricCard label="Pedidos" value="" loading />
        <MetricCard label="Ticket médio" value="" loading />
        <MetricCard label="Produtos vendidos" value="" loading />
      </section>

      <Card className="mt-6">
        <CardHeader>
          <Skeleton className="h-5 w-52" />
          <Skeleton className="mt-1.5 h-4 w-72" />
        </CardHeader>
        <CardContent>
          <div className="mb-3 flex gap-5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-[280px] w-full sm:h-[320px]" />
        </CardContent>
      </Card>

      <section className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <ListCardSkeleton rows={8} />
        <ListCardSkeleton rows={6} />
      </section>

      <section className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <ListCardSkeleton rows={7} />
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <MetricCard label="Novos clientes" value="" loading />
            <MetricCard label="Recorrentes" value="" loading />
          </div>
          <ListCardSkeleton rows={5} />
        </div>
      </section>
    </>
  );
}

function ListCardSkeleton({ rows }: { rows: number }) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-1.5 h-4 w-56" />
        <CardAction>
          <Skeleton className="h-8 w-28" />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3 px-6 pb-2">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="flex items-center gap-3">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-[70%]" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
