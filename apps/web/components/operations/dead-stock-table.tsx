import Link from 'next/link';

import { ProductThumbnail } from '@/components/products/product-thumbnail';
import { Money } from '@/components/shared/money';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { DeadStockRow } from '@/types/api';

/* Same column budget idea as the other lists: the money and the silence always
 * show, the identifiers come back as the scroll wrapper earns the room. */
const VARIANT_COLUMN = 'hidden @min-[860px]/table:table-cell';
const SKU_COLUMN = 'hidden @min-[1040px]/table:table-cell';
const VARIANT_INLINE = '@min-[860px]/table:hidden';

export function DeadStockTable({ rows }: { rows: DeadStockRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-4">Produto</TableHead>
          <TableHead className={cn('px-3', VARIANT_COLUMN)}>Variação</TableHead>
          <TableHead className={cn('px-3', SKU_COLUMN)}>SKU</TableHead>
          <TableHead className="px-3 text-right">Estoque</TableHead>
          <TableHead className="px-3 text-right">Valor parado</TableHead>
          <TableHead className="px-3">Última venda</TableHead>
          <TableHead className="pr-4 pl-3 text-right">Dias sem vender</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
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
                      className={cn('block truncate text-xs text-muted-foreground', VARIANT_INLINE)}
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

            <TableCell className="px-3 py-3 text-right font-medium text-foreground">
              <Money
                value={row.tiedUpValue}
                className={
                  row.costPrice === null ? 'underline decoration-dotted underline-offset-4' : ''
                }
              />
              {row.costPrice === null ? (
                <span className="block text-[11px] text-muted-foreground">a preço de venda</span>
              ) : null}
            </TableCell>

            <TableCell className="px-3 py-3 text-muted-foreground">
              {row.lastSoldAt ? (
                <span title={formatDate(row.lastSoldAt)}>{formatRelative(row.lastSoldAt)}</span>
              ) : (
                <span className="text-muted-foreground">nunca vendida</span>
              )}
            </TableCell>

            <TableCell className="px-3 py-3 pr-4 text-right">
              <span className="tabular font-display text-lg leading-none text-foreground">
                {row.daysSinceLastSale === null ? '—' : formatNumber(row.daysSinceLastSale)}
                {row.daysSinceLastSale === null ? null : (
                  <span className="ml-1 text-xs font-normal">d</span>
                )}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
