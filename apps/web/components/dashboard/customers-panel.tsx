import Link from 'next/link';
import { ArrowUpRight, Repeat2, UserPlus, Users } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { Money } from '@/components/shared/money';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatNumber, initials } from '@/lib/format';
import type { CustomerAnalytics } from '@/types/api';

interface CustomersPanelProps {
  analytics: CustomerAnalytics;
  /** `overview.definitions`, so each metric can explain itself on hover. */
  definitions: Record<string, string>;
}

/**
 * New versus returning is the health check; the top spenders below it are the
 * people worth a message. Five is deliberate — a longer list stops being a
 * short list of names and becomes a report.
 */
export function CustomersPanel({ analytics, definitions }: CustomersPanelProps) {
  const top = analytics.topCustomers.slice(0, 5);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <MetricCard
          label="Novos clientes"
          value={formatNumber(analytics.newCustomers.value)}
          change={analytics.newCustomers.changePercent}
          hint={definitions.newCustomers}
          icon={<UserPlus />}
        />
        <MetricCard
          label="Recorrentes"
          value={formatNumber(analytics.returningCustomers.value)}
          change={analytics.returningCustomers.changePercent}
          hint={definitions.returningCustomers}
          icon={<Repeat2 />}
        />
      </div>

      <Card className="gap-4">
        <CardHeader>
          <CardTitle>Clientes que mais compraram</CardTitle>
          <CardDescription>Por valor gasto no período</CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/customers">
                Ver clientes
                <ArrowUpRight aria-hidden />
              </Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="px-3 pb-2">
          {top.length === 0 ? (
            <EmptyState
              className="border-0 py-10"
              icon={<Users aria-hidden />}
              title="Nenhum cliente no período"
              description="Quando um pedido for pago, o cliente aparece nesta lista."
            />
          ) : (
            <ul>
              {top.map((customer) => (
                <li key={customer.id}>
                  <Link
                    href={`/customers/${customer.id}`}
                    className="flex items-center gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-muted/60"
                  >
                    <span
                      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-medium text-secondary-foreground"
                      aria-hidden
                    >
                      {initials(customer.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">
                        {customer.name}
                      </span>
                      <span className="tabular block text-xs text-muted-foreground">
                        {formatNumber(customer.ordersCount)}{' '}
                        {customer.ordersCount === 1 ? 'pedido' : 'pedidos'}
                      </span>
                    </span>
                    <Money value={customer.totalSpent} className="text-sm font-medium" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
