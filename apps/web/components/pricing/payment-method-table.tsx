import Link from 'next/link';
import { CreditCard } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Money } from '@/components/shared/money';
import {
  PAYMENT_METHOD_LABELS,
  formatPercentValue,
} from '@/components/pricing/pricing-options';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber } from '@/lib/format';
import type { PricingOverview } from '@/types/api';

/**
 * What each payment channel actually costs.
 *
 * The warning badge is the point of the table: a method with no rule has its
 * fee counted as ZERO, which quietly inflates the profit above. Saying "sem
 * regra" and linking to the price list is the difference between a number the
 * owner can act on and one that lies politely.
 */
export function PaymentMethodTable({
  rows,
}: {
  rows: PricingOverview['byPaymentMethod'];
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        className="border-0"
        icon={<CreditCard />}
        title="Nenhum pedido pago no período"
        description="Assim que houver pedidos pagos, o custo de cada meio de pagamento aparece aqui."
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Meio de pagamento</TableHead>
          <TableHead className="text-right">Pedidos</TableHead>
          <TableHead className="text-right">Receita líquida</TableHead>
          <TableHead className="text-right">Taxas</TableHead>
          <TableHead className="text-right">% efetivo</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.method}>
            <TableCell>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">
                  {PAYMENT_METHOD_LABELS[row.method]}
                </span>
                {row.hasRule ? null : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Link href="/pricing/fees">
                        <Badge variant="warning">Sem regra</Badge>
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent>
                      Nenhuma regra de taxa casa com esses pedidos, então a taxa deste meio
                      está sendo contada como zero. Cadastre a taxa do seu adquirente.
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
            </TableCell>
            <TableCell className="tabular text-right text-sm">
              {formatNumber(row.orders)}
            </TableCell>
            <TableCell className="text-right text-sm">
              <Money value={row.netRevenue} />
            </TableCell>
            <TableCell className="text-right text-sm">
              {row.hasRule ? (
                <Money value={row.paymentFee} />
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </TableCell>
            <TableCell className="tabular text-right text-sm">
              {row.hasRule ? (
                formatPercentValue(row.effectiveFeePercent)
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
