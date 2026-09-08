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
import { OrderAdjustments } from '@/components/sales/order-adjustments';
import type { AdjustmentProductOption } from '@/components/sales/order-adjustments';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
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
        {order.source === 'MANUAL' ? <Badge variant="secondary">Lançamento manual</Badge> : null}
        {order.isOnDemand ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline">Sob demanda</Badge>
            </TooltipTrigger>
            <TooltipContent>
              A peça foi produzida para este pedido, então o estoque não foi alterado.
            </TooltipContent>
          </Tooltip>
        ) : null}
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
        <div className="space-y-6">
          <OrderItemsPanel order={order} />
          {/* Where the unexpected costs of THIS sale get recorded — they are
              what separates the profit the store actually made from the profit
              the price list predicts. */}
          <OrderAdjustments
            orderId={order.id}
            adjustments={order.adjustments}
            products={adjustmentProductOptions(order)}
          />
        </div>

        <div className="space-y-6">
          <OrderCustomerCard order={order} />
          <OrderPaymentCard order={order} />
          <OrderShippingCard order={order} />
        </div>
      </div>
    </div>
  );
}

/**
 * The products this order's adjustments can be attributed to.
 *
 * Built here rather than imported from the adjustments component: that module
 * is marked 'use client', so a Server Component importing a function from it
 * receives a client reference, not the function, and calling it throws at
 * render time. Types are safe to import — they are erased at build.
 */
function adjustmentProductOptions(order: OrderDetail): AdjustmentProductOption[] {
  const seen = new Set<string>();
  const options: AdjustmentProductOption[] = [];

  for (const item of order.items) {
    if (!item.productId || seen.has(item.productId)) continue;
    seen.add(item.productId);
    options.push({
      productId: item.productId,
      name: item.name,
      variantName: item.variantName,
      sku: item.sku,
    });
  }

  return options;
}
