import Link from 'next/link';

import {
  COMMISSION_BASIS_HINTS,
  COMMISSION_BASIS_LABELS,
  CommissionStatusBadge,
  formatRate,
} from '@/components/partners/commission-labels';
import { Money } from '@/components/shared/money';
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
import { formatCurrency, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CommissionEntryDto, CommissionsResponse } from '@/types/api';

/**
 * The proof. Every row is one commission traced to the pedido that caused it,
 * so "por que devo R$ 312 para a Ema?" is answered by scrolling, not by
 * recalculating.
 *
 * `base` and `taxa %` are shown next to the resulting `comissão` deliberately:
 * the three together are the whole formula, and a wrong basis is visible at a
 * glance instead of only in the total.
 */
export function CommissionsLedger({ entries }: { entries: CommissionEntryDto[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-24">Pedido</TableHead>
          <TableHead>Data</TableHead>
          <TableHead>Cliente</TableHead>
          <TableHead>Cupom</TableHead>
          <TableHead>Base</TableHead>
          <TableHead className="text-right">Valor da base</TableHead>
          <TableHead className="text-right">Taxa</TableHead>
          <TableHead className="text-right">Comissão</TableHead>
          <TableHead>Situação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => (
          // No row-wide link overlay here: the basis cell carries a tooltip,
          // and a stretched anchor would swallow every hover in the row.
          <TableRow key={entry.id}>
            <TableCell className="font-medium">
              <Link
                href={`/orders/${entry.orderId}`}
                className="tabular rounded-sm font-mono text-sm text-foreground outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50"
                aria-label={`Abrir pedido número ${entry.orderNumber}`}
              >
                #{entry.orderNumber}
              </Link>
            </TableCell>
            <TableCell className="tabular text-muted-foreground">
              {formatDate(entry.orderPlacedAt)}
            </TableCell>
            <TableCell className="max-w-56">
              <div className="truncate text-foreground">
                {entry.customerName ?? 'Cliente não identificado'}
              </div>
            </TableCell>
            <TableCell>
              <Badge variant="secondary" className="font-mono">
                {entry.couponCode}
              </Badge>
            </TableCell>
            <TableCell className="text-muted-foreground">
              {/* The hint is what stops the basis from being a mystery word:
                  it is the sentence that decides how much is owed. */}
              <Tooltip>
                <TooltipTrigger
                  type="button"
                  className="cursor-help rounded-sm underline decoration-dotted underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {COMMISSION_BASIS_LABELS[entry.basis]}
                </TooltipTrigger>
                <TooltipContent>{COMMISSION_BASIS_HINTS[entry.basis]}</TooltipContent>
              </Tooltip>
            </TableCell>
            <TableCell className="text-right text-muted-foreground">
              <Money value={entry.basisAmount} />
            </TableCell>
            <TableCell className="tabular text-right text-muted-foreground">
              {formatRate(entry.ratePercent)}
            </TableCell>
            <TableCell className="text-right font-medium text-foreground">
              <Money value={entry.amount} />
            </TableCell>
            <TableCell>
              <CommissionStatusBadge status={entry.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The four buckets of whatever the ledger is currently showing. `total` counts
 * cancelled entries too, so the parts always add up to it.
 */
export function CommissionsSummary({
  summary,
  className,
}: {
  summary: CommissionsResponse['summary'];
  className?: string;
}) {
  const items: Array<{ label: string; value: number; tone?: string }> = [
    { label: 'Total', value: summary.total, tone: 'text-foreground' },
    {
      label: 'Pendente',
      value: summary.pending,
      tone: 'text-warning-foreground dark:text-warning',
    },
    { label: 'Aprovada', value: summary.approved },
    { label: 'Paga', value: summary.paid, tone: 'text-success' },
    { label: 'Cancelada', value: summary.cancelled },
  ];

  return (
    <dl className={cn('flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs', className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className={cn('tabular font-medium', item.tone ?? 'text-muted-foreground')}>
            {formatCurrency(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
