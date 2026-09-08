import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, CalendarClock, Receipt, ShoppingBag, StickyNote, Wallet } from 'lucide-react';

import { CustomerProfileHeader } from '@/components/customers/customer-profile';
import { OrdersTable } from '@/components/orders/orders-table';
import { TableShell } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { apiFetchOrNull } from '@/lib/api';
import { formatCurrency, formatDate, formatNumber, formatRelative } from '@/lib/format';
import type { CustomerDetail } from '@/types/api';

interface CustomerPageProps {
  params: Promise<{ id: string }>;
}

function getCustomer(id: string): Promise<CustomerDetail | null> {
  return apiFetchOrNull<CustomerDetail>(`/customers/${encodeURIComponent(id)}`);
}

export async function generateMetadata({ params }: CustomerPageProps): Promise<Metadata> {
  const { id } = await params;
  const customer = await getCustomer(id);
  return { title: customer ? customer.name : 'Cliente não encontrado' };
}

export default async function CustomerDetailPage({ params }: CustomerPageProps) {
  const { id } = await params;
  const customer = await getCustomer(id);

  if (!customer) notFound();

  return (
    <div>
      <Link
        href="/customers"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Clientes
      </Link>

      <CustomerProfileHeader customer={customer} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total gasto"
          value={formatCurrency(customer.totalSpent)}
          icon={<Wallet />}
          hint="Soma do total dos pedidos pagos (ou parcialmente pagos) e não cancelados."
        />
        <MetricCard
          label="Pedidos"
          value={formatNumber(customer.ordersCount)}
          icon={<ShoppingBag />}
          hint="Quantidade de pedidos válidos deste cliente."
        />
        <MetricCard
          label="Ticket médio"
          value={formatCurrency(customer.averageOrderValue)}
          icon={<Receipt />}
          hint="Total gasto dividido pela quantidade de pedidos válidos."
        />
        <MetricCard
          label="Último pedido"
          value={formatRelative(customer.lastOrderAt)}
          icon={<CalendarClock />}
          footnote={customer.lastOrderAt ? formatDate(customer.lastOrderAt) : undefined}
        />
      </div>

      {customer.note ? (
        <div className="mt-6 flex items-start gap-3 rounded-lg border border-dashed bg-muted/40 px-4 py-3">
          <StickyNote className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-sm whitespace-pre-line text-muted-foreground">{customer.note}</p>
        </div>
      ) : null}

      <section className="mt-8">
        <h2 className="mb-4 font-display text-lg text-foreground">Histórico de pedidos</h2>

        {customer.orders.length > 0 ? (
          <TableShell>
            <OrdersTable orders={customer.orders} showCustomer={false} />
          </TableShell>
        ) : (
          <EmptyState
            icon={<ShoppingBag />}
            title="Nenhum pedido ainda"
            description="Este cliente tem cadastro na loja, mas ainda não fez nenhum pedido."
          />
        )}
      </section>
    </div>
  );
}
