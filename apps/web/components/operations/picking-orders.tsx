import Link from 'next/link';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import type { PickingListResponse } from '@/types/api';

type PickingOrder = PickingListResponse['orders'][number];

function destination(order: PickingOrder): string {
  if (order.shippingCity && order.shippingState) {
    return `${order.shippingCity}/${order.shippingState}`;
  }
  return order.shippingCity ?? order.shippingState ?? '—';
}

/**
 * The other half of the batch: which orders these units belong to, so a picked
 * pile can be checked against the packing bench before anything is sealed.
 */
export function PickingOrders({ orders }: { orders: PickingOrder[] }) {
  return (
    <Card data-picking-panel>
      <CardHeader>
        <CardTitle>Pedidos</CardTitle>
        <CardDescription>
          {formatNumber(orders.length)} {orders.length === 1 ? 'pedido' : 'pedidos'} neste lote
        </CardDescription>
      </CardHeader>

      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pr-3 pl-4">Pedido</TableHead>
              <TableHead className="px-3">Cliente</TableHead>
              <TableHead className="px-3 text-right">Itens</TableHead>
              <TableHead className="pr-4 pl-3">Destino</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.id} data-picking-row>
                <TableCell className="py-3 pr-3 pl-4">
                  <Link
                    href={`/orders/${order.id}`}
                    className="tabular font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    #{formatNumber(order.number)}
                  </Link>
                </TableCell>
                <TableCell className="max-w-52 px-3 py-3">
                  <span
                    className="block truncate"
                    title={order.customerName ?? undefined}
                  >
                    {order.customerName ?? 'Venda balcão'}
                  </span>
                </TableCell>
                <TableCell className="tabular px-3 py-3 text-right text-muted-foreground">
                  {formatNumber(order.itemCount)}
                </TableCell>
                <TableCell className="max-w-48 px-3 py-3 pr-4">
                  <span className="block truncate">{destination(order)}</span>
                  {order.shippingMethod ? (
                    <span
                      className="block truncate text-xs text-muted-foreground"
                      title={order.shippingMethod}
                    >
                      {order.shippingMethod}
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
