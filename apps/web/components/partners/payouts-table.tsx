import Link from 'next/link';

import { MarkPeriodPaidButton } from '@/components/partners/mark-period-paid-button';
import { Money } from '@/components/shared/money';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PayoutRow } from '@/types/api';

/** Pendente + aprovada: what still has to leave the account this month. */
/** Renders a social handle with exactly one leading @, wherever it came from. */
function formatHandle(handle: string): string {
  return `@${handle.replace(/^@+/, '')}`;
}

export function owedOf(row: PayoutRow): number {
  return row.pending + row.approved;
}

export interface PayoutTotals {
  orders: number;
  revenueGenerated: number;
  commissionTotal: number;
  paid: number;
  owed: number;
}

/**
 * The column sums. Exported so the cards above the sheet and the footer row
 * below it are literally the same number — a summary that disagrees with the
 * table it summarises is worse than no summary.
 */
export function sumPayouts(rows: PayoutRow[]): PayoutTotals {
  return rows.reduce<PayoutTotals>(
    (accumulator, row) => ({
      orders: accumulator.orders + row.orders,
      revenueGenerated: accumulator.revenueGenerated + row.revenueGenerated,
      commissionTotal: accumulator.commissionTotal + row.commissionTotal,
      paid: accumulator.paid + row.paid,
      owed: accumulator.owed + owedOf(row),
    }),
    { orders: 0, revenueGenerated: 0, commissionTotal: 0, paid: 0, owed: 0 },
  );
}

/**
 * A folha de pagamento do mês. Deliberately narrow: parceiro, o que ele gerou,
 * o que já recebeu e o que falta — the six columns an accountant reads.
 *
 * The action column is `print:hidden`; on paper the sheet is a statement, and a
 * button that cannot be pressed is only noise.
 */
export function PayoutsTable({ rows }: { rows: PayoutRow[] }) {
  const totals = sumPayouts(rows);

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Parceiro</TableHead>
          <TableHead className="text-right">Pedidos</TableHead>
          <TableHead className="text-right">Receita gerada</TableHead>
          <TableHead className="text-right">Comissão do mês</TableHead>
          <TableHead className="text-right">Já paga</TableHead>
          <TableHead className="text-right">A pagar</TableHead>
          <TableHead className="text-right print:hidden">Ação</TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        {rows.map((row) => {
          const owed = owedOf(row);

          return (
            <TableRow key={row.partnerId}>
              <TableCell className="max-w-72">
                <div className="truncate">
                  <Link
                    href={`/partners/${row.partnerId}?period=${row.period}#extrato`}
                    className="rounded-sm font-medium text-foreground outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {row.partnerName}
                  </Link>
                </div>
                {row.handle ? (
                  <div className="truncate text-xs text-muted-foreground">{formatHandle(row.handle)}</div>
                ) : null}
              </TableCell>

              <TableCell className="tabular text-right text-muted-foreground">
                {formatNumber(row.orders)}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={row.revenueGenerated} />
              </TableCell>
              <TableCell className="text-right text-foreground">
                <Money value={row.commissionTotal} />
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={row.paid} />
              </TableCell>
              <TableCell className="text-right">
                <Money
                  value={owed}
                  className={cn(
                    'font-display text-base',
                    owed > 0 ? 'text-foreground' : 'text-muted-foreground',
                  )}
                />
              </TableCell>

              <TableCell className="text-right print:hidden">
                {owed > 0 ? (
                  <MarkPeriodPaidButton
                    partnerId={row.partnerId}
                    partnerName={row.partnerName}
                    period={row.period}
                    owed={owed}
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {row.paid > 0 ? 'Pago' : '—'}
                  </span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>

      <TableFooter>
        <TableRow className="hover:bg-transparent">
          <TableCell className="font-medium text-foreground">Total</TableCell>
          <TableCell className="tabular text-right text-muted-foreground">
            {formatNumber(totals.orders)}
          </TableCell>
          <TableCell className="text-right text-muted-foreground">
            <Money value={totals.revenueGenerated} />
          </TableCell>
          <TableCell className="text-right text-foreground">
            <Money value={totals.commissionTotal} />
          </TableCell>
          <TableCell className="text-right text-muted-foreground">
            <Money value={totals.paid} />
          </TableCell>
          <TableCell className="text-right">
            <Money value={totals.owed} className="font-display text-base text-foreground" />
          </TableCell>
          <TableCell className="print:hidden" />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
