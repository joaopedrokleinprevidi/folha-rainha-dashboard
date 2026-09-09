import { Money } from '@/components/shared/money';
import { formatPercentValue } from '@/components/pricing/pricing-options';
import { ProductThumbnail } from '@/components/products/product-thumbnail';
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
import { cn } from '@/lib/utils';
import type { ProductProfitRow } from '@/types/api';

/**
 * Profit per product.
 *
 * The column is called "lucro bruto" and not "lucro" on purpose: a payment fee
 * and a partner commission are charged to the ORDER, never to a line inside it,
 * so no honest per-product row can carry net profit.
 *
 * A product whose cost was never registered renders a dash, never a zero. A
 * zero would read as "this cost nothing", which is exactly the lie that makes
 * the margin column worth distrusting.
 */
export function ProductProfitTable({ rows }: { rows: ProductProfitRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Produto</TableHead>
          <TableHead className="text-right">Unidades</TableHead>
          <TableHead className="text-right">Receita líquida</TableHead>
          <TableHead className="text-right">CMV</TableHead>
          <TableHead className="text-right">Lucro bruto</TableHead>
          <TableHead className="text-right">Margem bruta</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const unknown = row.costCoverage === 'MISSING';
          const partial = row.costCoverage === 'PARTIAL';

          return (
            <TableRow key={rowKey(row)}>
              <TableCell className="max-w-[22rem]">
                <div className="flex min-w-0 items-center gap-3">
                  <ProductThumbnail src={row.imageUrl} alt="" className="size-9" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{row.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[row.variantName, row.sku].filter(Boolean).join(' · ') || '—'}
                    </p>
                  </div>
                </div>
              </TableCell>
              <TableCell className="tabular text-right text-sm">
                {formatNumber(row.unitsSold)}
              </TableCell>
              <TableCell className="text-right text-sm">
                <Money value={row.netRevenue} />
              </TableCell>
              <TableCell className="text-right text-sm">
                {unknown ? <UnknownCost /> : <Money value={row.cogs} />}
              </TableCell>
              <TableCell
                className={cn(
                  'text-right text-sm',
                  !unknown && row.grossProfit < 0 && 'text-destructive',
                )}
              >
                {unknown ? <UnknownCost /> : <Money value={row.grossProfit} />}
              </TableCell>
              <TableCell className="tabular text-right text-sm">
                {unknown ? (
                  <UnknownCost />
                ) : partial ? (
                  <Tooltip>
                    <TooltipTrigger className="cursor-help underline decoration-warning decoration-dotted underline-offset-4">
                      {formatPercentValue(row.marginPercent)}
                    </TooltipTrigger>
                    <TooltipContent>
                      Parte das unidades vendidas não tem custo cadastrado, então esta margem
                      está superestimada.
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  formatPercentValue(row.marginPercent)
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function UnknownCost() {
  return (
    <Tooltip>
      <TooltipTrigger className="cursor-help text-muted-foreground">—</TooltipTrigger>
      <TooltipContent>
        Custo não cadastrado para este produto. Sem ele não dá para dizer o lucro — e um zero
        aqui seria mentira.
      </TooltipContent>
    </Tooltip>
  );
}

/** Rows may have no catalog link at all, so the name is the last-resort key. */
function rowKey(row: ProductProfitRow): string {
  return [row.productId ?? 'sem-produto', row.variantId ?? '', row.name].join('::');
}
