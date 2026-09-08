import Link from 'next/link';
import { ArrowUpRight, ReceiptText } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Money } from '@/components/shared/money';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDate } from '@/lib/format';
import type { OrderListItem } from '@/types/api';

interface RecentOrdersProps {
  orders: OrderListItem[];
}

/**
 * The last handful of orders, newest first. Whole rows are links so the target
 * is comfortable on a phone; a cancelled order shows its order status instead
 * of its payment status, because that is the fact that matters about it.
 */
export function RecentOrders({ orders }: RecentOrdersProps) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Pedidos recentes</CardTitle>
        <CardDescription>Últimos pedidos recebidos pela loja</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/orders">
              Ver todos
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0 pb-0">
        {orders.length === 0 ? (
          <EmptyState
            className="mx-6 mb-6 border-0 py-10"
            icon={<ReceiptText aria-hidden />}
            title="Nenhum pedido ainda"
            description="Os pedidos aparecem aqui assim que a loja registrar a primeira venda."
          />
        ) : (
          <ul className="divide-y border-t">
            {orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/orders/${order.id}`}
                  className="flex items-center gap-3 px-6 py-3 transition-colors hover:bg-muted/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="tabular block text-sm font-medium text-foreground">
                      #{order.number}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {order.customerName ?? 'Cliente não identificado'}
                    </span>
                  </span>

                  {order.status === 'CANCELLED' ? (
                    <OrderStatusBadge status={order.status} className="hidden sm:inline-flex" />
                  ) : (
                    <PaymentStatusBadge
                      status={order.paymentStatus}
                      className="hidden sm:inline-flex"
                    />
                  )}

                  <span className="shrink-0 text-right">
                    <Money value={order.total} className="block text-sm font-medium" />
                    <span className="tabular block text-xs text-muted-foreground">
                      {formatDate(order.placedAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
