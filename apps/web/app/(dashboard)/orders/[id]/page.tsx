import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Info } from 'lucide-react';

import {
  OrderCustomerCard,
  OrderPaymentCard,
  OrderShippingCard,
} from '@/components/orders/order-detail-cards';
import { OrderItemsPanel } from '@/components/orders/order-items-panel';
import { PageHeader } from '@/components/shared/page-header';
import {
  FulfillmentStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '@/components/shared/status-badge';
import { apiFetchOrNull } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { OrderDetail } from '@/types/api';

interface OrderPageProps {
  params: Promise<{ id: string }>;
}

function getOrder(id: string): Promise<OrderDetail | null> {
  return apiFetchOrNull<OrderDetail>(`/orders/${encodeURIComponent(id)}`);
}

export async function generateMetadata({ params }: OrderPageProps): Promise<Metadata> {
  const { id } = await params;
  const order = await getOrder(id);
  return { title: order ? `Pedido #${order.number}` : 'Pedido não encontrado' };
}

export default async function OrderDetailPage({ params }: OrderPageProps) {
  const { id } = await params;
  const order = await getOrder(id);

  if (!order) notFound();

  return (
    <div>
      <Link
        href="/orders"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Pedidos
      </Link>

      <PageHeader
        title={`Pedido #${order.number}`}
        description={`Realizado em ${formatDateTime(order.placedAt)}`}
      >
        <PaymentStatusBadge status={order.paymentStatus} />
        <FulfillmentStatusBadge status={order.fulfillmentStatus} />
        <OrderStatusBadge status={order.status} />
      </PageHeader>

      {order.countsAsRevenue ? null : (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-dashed bg-muted/40 px-4 py-3">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">
            Este pedido não é contabilizado nas métricas de receita.{' '}
            {order.cancelledAt
              ? `Ele foi cancelado em ${formatDateTime(order.cancelledAt)}.`
              : 'Só entram no faturamento os pedidos pagos (ou parcialmente pagos) e não cancelados.'}
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
        <OrderItemsPanel order={order} />

        <div className="space-y-6">
          <OrderCustomerCard order={order} />
          <OrderPaymentCard order={order} />
          <OrderShippingCard order={order} />
        </div>
      </div>
    </div>
  );
}
