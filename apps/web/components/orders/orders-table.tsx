import Link from 'next/link';

import { Money } from '@/components/shared/money';
import {
  FulfillmentStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '@/components/shared/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { OrderListItem } from '@/types/api';

interface OrdersTableProps {
  orders: OrderListItem[];
  /** Dropped on a customer's own page, where every row is the same person. */
  showCustomer?: boolean;
  className?: string;
}

/**
 * The one row treatment for an order, reused by /orders and by a customer's
 * order history so a pedido never looks like two different things.
 *
 * The whole row is clickable: the order number holds the real link and
 * stretches over the row with a pseudo-element, which keeps a single, sane
 * tab stop per row instead of wrapping every cell in an anchor.
 */
export function OrdersTable({ orders, showCustomer = true, className }: OrdersTableProps) {
  return (
    <Table className={className}>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-24">Nº</TableHead>
          <TableHead>Data</TableHead>
          {showCustomer ? <TableHead>Cliente</TableHead> : null}
          <TableHead className="text-right">Itens</TableHead>
          <TableHead>Pagamento</TableHead>
          <TableHead>Envio</TableHead>
          <TableHead>Situação</TableHead>
          <TableHead className="text-right">Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orders.map((order) => (
          <TableRow
            key={order.id}
            className="relative has-[a:focus-visible]:bg-muted/60"
          >
            <TableCell className="font-medium">
              <Link
                href={`/orders/${order.id}`}
                className="tabular font-mono text-sm text-foreground outline-none after:absolute after:inset-0 hover:text-primary"
                aria-label={`Abrir pedido número ${order.number}`}
              >
                #{order.number}
              </Link>
            </TableCell>
            <TableCell className="tabular text-muted-foreground">
              {formatDateTime(order.placedAt)}
            </TableCell>
            {showCustomer ? (
              <TableCell className="max-w-[16rem]">
                <div className="truncate text-foreground">
                  {order.customerName ?? 'Cliente não identificado'}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {order.contactEmail ?? 'Sem e-mail'}
                </div>
              </TableCell>
            ) : null}
            <TableCell className="tabular text-right text-muted-foreground">
              {formatNumber(order.itemCount)}
            </TableCell>
            <TableCell>
              <PaymentStatusBadge status={order.paymentStatus} />
            </TableCell>
            <TableCell>
              <FulfillmentStatusBadge status={order.fulfillmentStatus} />
            </TableCell>
            <TableCell>
              <OrderStatusBadge status={order.status} />
            </TableCell>
            <TableCell className="text-right font-medium text-foreground">
              <Money value={order.total} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
