import { TableShell } from '@/components/shared/data-table-shell';
import { Money } from '@/components/shared/money';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { OrderDetail } from '@/types/api';

/** The items of an order and the money they add up to, in one card. */
export function OrderItemsPanel({ order }: { order: OrderDetail }) {
  return (
    <TableShell>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Produto</TableHead>
            <TableHead>SKU</TableHead>
            <TableHead className="text-right">Qtd.</TableHead>
            <TableHead className="text-right">Preço unit.</TableHead>
            <TableHead className="text-right">Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {order.items.map((item) => (
            <TableRow key={item.id} className="hover:bg-transparent">
              <TableCell className="max-w-[22rem] whitespace-normal">
                <div className="font-medium text-foreground">{item.name}</div>
                {item.variantName ? (
                  <div className="mt-0.5 text-xs text-muted-foreground">{item.variantName}</div>
                ) : null}
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {item.sku ?? '—'}
              </TableCell>
              <TableCell className="tabular text-right text-muted-foreground">
                {formatNumber(item.quantity)}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={item.unitPrice} />
              </TableCell>
              <TableCell className="text-right font-medium text-foreground">
                <Money value={item.total} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="border-t bg-muted/20 px-4 py-4 sm:px-6">
        <dl className="ml-auto w-full max-w-xs space-y-2.5 text-sm">
          <TotalsRow label="Subtotal" value={order.subtotal} />
          <TotalsRow
            label="Desconto"
            value={order.discount > 0 ? -order.discount : 0}
            className={cn(order.discount > 0 && 'text-destructive')}
          />
          <TotalsRow label="Frete" value={order.shipping} />
          {order.tax !== 0 ? <TotalsRow label="Impostos" value={order.tax} /> : null}
          <div className="mt-3 flex items-baseline justify-between gap-4 border-t pt-3">
            <dt className="text-sm font-medium text-foreground">Total</dt>
            <dd className="tabular font-display text-xl text-foreground">
              {formatCurrency(order.total)}
            </dd>
          </div>
        </dl>
      </div>
    </TableShell>
  );
}

function TotalsRow({
  label,
  value,
  className,
}: {
  label: string;
  value: number;
  className?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('tabular text-foreground', className)}>{formatCurrency(value)}</dd>
    </div>
  );
}
