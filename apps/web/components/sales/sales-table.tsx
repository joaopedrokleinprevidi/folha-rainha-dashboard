import Link from 'next/link';
import { Hammer } from 'lucide-react';

import { ChannelBadge, describePaymentMethod } from '@/components/sales/sale-options';
import { SaleRowActions } from '@/components/sales/sale-row-actions';
import { Money } from '@/components/shared/money';
import { PaymentStatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { OrderListItem, PaymentMethodKind } from '@/types/api';

/**
 * A lançamento is an order, so it links to the ordinary order screen rather
 * than to a detail page of its own — there is only one truth about a sale and
 * it lives at /orders/:id.
 *
 * `isOnDemand` and the payment method are not on `OrderListItem`; the sales
 * page hydrates them from each row's detail. See the comment there.
 */
export interface ManualSaleRow extends OrderListItem {
  isOnDemand: boolean;
  paymentMethodKind: PaymentMethodKind | null;
  cardBrand: string | null;
  installments: number | null;
}

export function SalesTable({ sales }: { sales: ManualSaleRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-20">Nº</TableHead>
          <TableHead>Data</TableHead>
          <TableHead>Canal</TableHead>
          <TableHead>Cliente</TableHead>
          <TableHead className="text-right">Itens</TableHead>
          <TableHead>Pagamento</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead>Produção</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Ações</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sales.map((sale) => (
          <TableRow key={sale.id} className="has-[a:focus-visible]:bg-muted/60">
            <TableCell className="font-medium">
              <Link
                href={`/orders/${sale.id}`}
                className="tabular font-mono text-sm text-foreground outline-none hover:text-primary"
                aria-label={`Abrir lançamento número ${sale.number}`}
              >
                #{sale.number}
              </Link>
            </TableCell>
            <TableCell className="tabular text-muted-foreground">
              {formatDateTime(sale.placedAt)}
            </TableCell>
            <TableCell>
              <ChannelBadge channel={sale.channel} />
            </TableCell>
            <TableCell className="max-w-[14rem]">
              <div className="truncate text-foreground">
                {sale.customerName ?? 'Venda de balcão'}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {sale.contactEmail ?? 'Sem e-mail'}
              </div>
            </TableCell>
            <TableCell className="tabular text-right text-muted-foreground">
              {formatNumber(sale.itemCount)}
            </TableCell>
            <TableCell>
              <div className="flex flex-col items-start gap-1">
                <PaymentStatusBadge status={sale.paymentStatus} />
                <span className="text-xs text-muted-foreground">
                  {describePaymentMethod(
                    sale.paymentMethodKind,
                    sale.cardBrand,
                    sale.installments,
                  )}
                </span>
              </div>
            </TableCell>
            <TableCell className="text-right font-medium text-foreground">
              <Money value={sale.total} />
            </TableCell>
            <TableCell>
              {sale.isOnDemand ? (
                <Badge variant="secondary" className="gap-1.5">
                  <Hammer aria-hidden />
                  Sob demanda
                </Badge>
              ) : (
                <span className="text-xs text-muted-foreground">Do estoque</span>
              )}
            </TableCell>
            <TableCell className="text-right">
              <SaleRowActions
                orderId={sale.id}
                number={sale.number}
                isOnDemand={sale.isOnDemand}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
