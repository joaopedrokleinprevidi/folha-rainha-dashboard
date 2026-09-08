import Link from 'next/link';

import { URGENCY_TEXT, daysOfStockTone } from '@/components/operations/operations-options';
import { ProductThumbnail } from '@/components/products/product-thumbnail';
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
import type { RestockRow } from '@/types/api';

/*
 * Column budget, measured against the scroll wrapper (see `@container/table` in
 * `ui/table`). Produto, Estoque, Dias de estoque, Sugestão and Custo always
 * show; Vendidas, Variação and SKU come back as the table earns the room. When
 * Variação is hidden it moves under the product name rather than vanishing —
 * two variants of one product would otherwise render as identical rows.
 */
const SOLD_COLUMN = 'hidden @min-[780px]/table:table-cell';
const VARIANT_COLUMN = 'hidden @min-[940px]/table:table-cell';
const SKU_COLUMN = 'hidden @min-[1120px]/table:table-cell';
const VARIANT_INLINE = '@min-[940px]/table:hidden';

interface RestockTableProps {
  rows: RestockRow[];
  lookbackDays: number;
}

export function RestockTable({ rows, lookbackDays }: RestockTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-4">Produto</TableHead>
          <TableHead className={cn('px-3', VARIANT_COLUMN)}>Variação</TableHead>
          <TableHead className={cn('px-3', SKU_COLUMN)}>SKU</TableHead>
          <TableHead className="px-3 text-right">Estoque</TableHead>
          <TableHead className={cn('px-3 text-right', SOLD_COLUMN)}>
            Vendidas ({lookbackDays}d)
          </TableHead>
          <TableHead className="px-3 text-right">Dias de estoque</TableHead>
          <TableHead className="px-3 text-right">Sugestão</TableHead>
          <TableHead className="pr-4 pl-3 text-right">Custo estimado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const tone = daysOfStockTone(row.daysOfStock);
          const lineCost = row.costPrice === null ? null : row.suggestedQuantity * row.costPrice;

          return (
            <TableRow key={row.variantId}>
              <TableCell className="py-3 pr-3 pl-4">
                <div className="flex items-center gap-3">
                  <ProductThumbnail src={row.imageUrl} alt={row.productName} />
                  <div className="max-w-60 min-w-0">
                    <Link
                      href={`/products/${row.productId}`}
                      title={row.productName}
                      className="block truncate font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {row.productName}
                    </Link>
                    {row.variantName ? (
                      <span
                        className={cn(
                          'block truncate text-xs text-muted-foreground',
                          VARIANT_INLINE,
                        )}
                      >
                        {row.variantName}
                      </span>
                    ) : null}
                  </div>
                </div>
              </TableCell>

              <TableCell className={cn('px-3 py-3 text-muted-foreground', VARIANT_COLUMN)}>
                <span className="block max-w-40 truncate" title={row.variantName ?? undefined}>
                  {row.variantName ?? '—'}
                </span>
              </TableCell>

              <TableCell className={cn('tabular px-3 py-3 text-muted-foreground', SKU_COLUMN)}>
                <span className="block max-w-44 truncate" title={row.sku ?? undefined}>
                  {row.sku ?? '—'}
                </span>
              </TableCell>

              <TableCell className="tabular px-3 py-3 text-right">
                {formatNumber(row.stock)}
              </TableCell>

              <TableCell
                className={cn('tabular px-3 py-3 text-right text-muted-foreground', SOLD_COLUMN)}
              >
                {formatNumber(row.unitsSold)}
              </TableCell>

              <TableCell className="px-3 py-3 text-right">
                {row.daysOfStock === null ? (
                  <span
                    className="text-xs text-muted-foreground"
                    title={`Nada vendido nos últimos ${lookbackDays} dias.`}
                  >
                    sem giro
                  </span>
                ) : (
                  <span
                    className={cn('tabular font-display text-lg leading-none', URGENCY_TEXT[tone])}
                    title={`${formatNumber(row.dailyVelocity)} unidades por dia nos últimos ${lookbackDays} dias.`}
                  >
                    {formatNumber(row.daysOfStock)}
                    <span className="ml-1 text-xs font-normal">d</span>
                  </span>
                )}
              </TableCell>

              <TableCell className="tabular px-3 py-3 text-right font-medium text-foreground">
                {formatNumber(row.suggestedQuantity)}
              </TableCell>

              <TableCell className="px-3 py-3 pr-4 text-right">
                {lineCost === null ? (
                  <Link
                    href="/pricing/costs"
                    title="Sem custo cadastrado — definir agora"
                    className="text-muted-foreground underline decoration-dotted underline-offset-4 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    —
                  </Link>
                ) : (
                  <span className="tabular">{formatCurrency(lineCost)}</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
