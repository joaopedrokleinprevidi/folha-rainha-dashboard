import Link from 'next/link';

import { formatPeriod } from '@/components/partners/commission-labels';
import { MarkPeriodPaidButton } from '@/components/partners/mark-period-paid-button';
import { Money } from '@/components/shared/money';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PartnerDetail } from '@/types/api';

interface PartnerPeriodsTableProps {
  partnerId: string;
  partnerName: string;
  periods: PartnerDetail['periods'];
  /** The month the ledger below is currently filtered to, if any. */
  selectedPeriod?: string;
}

/**
 * The partner's ledger folded into months — the shape a payout conversation
 * actually takes ("quanto foi setembro?").
 *
 * Each month links the ledger below to itself: the row says how much, and the
 * link shows which sales produced it.
 */
export function PartnerPeriodsTable({
  partnerId,
  partnerName,
  periods,
  selectedPeriod,
}: PartnerPeriodsTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Mês</TableHead>
          <TableHead className="text-right">Pedidos</TableHead>
          <TableHead className="text-right">Receita gerada</TableHead>
          <TableHead className="text-right">Comissão</TableHead>
          <TableHead className="text-right">A pagar</TableHead>
          <TableHead className="text-right">Paga</TableHead>
          <TableHead className="text-right">Ação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {periods.map((period) => {
          const owed = period.pending + period.approved;
          const selected = period.period === selectedPeriod;

          return (
            <TableRow
              key={period.period}
              className={cn('hover:bg-muted/50', selected && 'bg-accent/10 hover:bg-accent/15')}
            >
              <TableCell>
                <Link
                  href={
                    selected
                      ? `/partners/${partnerId}#extrato`
                      : `/partners/${partnerId}?period=${period.period}#extrato`
                  }
                  aria-current={selected ? 'true' : undefined}
                  className="font-medium text-foreground underline-offset-4 outline-none hover:text-primary hover:underline focus-visible:underline"
                >
                  {formatPeriod(period.period)}
                </Link>
              </TableCell>
              <TableCell className="tabular text-right text-muted-foreground">
                {formatNumber(period.orders)}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={period.revenueGenerated} />
              </TableCell>
              <TableCell className="text-right font-medium text-foreground">
                <Money value={period.commissionTotal} />
              </TableCell>
              <TableCell className="text-right">
                <Money
                  value={owed}
                  className={cn(
                    'font-medium',
                    owed > 0 ? 'text-warning-foreground dark:text-warning' : 'text-muted-foreground',
                  )}
                />
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={period.paid} />
              </TableCell>
              <TableCell className="text-right">
                {owed > 0 ? (
                  <MarkPeriodPaidButton
                    partnerId={partnerId}
                    partnerName={partnerName}
                    period={period.period}
                    owed={owed}
                    label="Marcar mês como pago"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {period.paid > 0 ? 'Tudo pago' : '—'}
                  </span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
