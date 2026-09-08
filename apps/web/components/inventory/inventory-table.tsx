import Link from 'next/link';

import { ProductThumbnail } from '@/components/products/product-thumbnail';
import { StockLevelBadge } from '@/components/shared/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InventoryRow } from '@/types/api';

import { StockEditor } from './stock-editor';

function rowLabel(row: InventoryRow): string {
  return row.variantName ? `${row.productName} — ${row.variantName}` : row.productName;
}

/*
 * Column budget, measured against the scroll wrapper's own width rather than the
 * viewport (see the `@container/table` note in `ui/table`). Produto, Preço,
 * Estoque and Nível cost ~690px and always show; Variante and SKU come back as
 * the table earns the room. SKUs here run long — "CAM-BEIJA-FLOR-DAIME-P" alone
 * claimed 320px before this — so both text columns are capped and truncated,
 * with the full value on `title`.
 *
 * When Variante is hidden it moves under the product name instead of vanishing,
 * because two variants of one product would otherwise render as identical rows.
 * SKU is the only thing that leaves the table, and the product page's variants
 * table lists it in full.
 */

/** ~845px of columns once the variant name gets its own cell. */
const VARIANT_COLUMN = 'hidden @min-[885px]/table:table-cell';
/** ~1030px with the SKU. */
const SKU_COLUMN = 'hidden @min-[1070px]/table:table-cell';
/** The mirror of VARIANT_COLUMN: the inline fallback under the product name. */
const VARIANT_INLINE = '@min-[885px]/table:hidden';

export function InventoryTable({ rows }: { rows: InventoryRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-4">Produto</TableHead>
          <TableHead className={cn('px-3', VARIANT_COLUMN)}>Variante</TableHead>
          <TableHead className={cn('px-3', SKU_COLUMN)}>SKU</TableHead>
          <TableHead className="px-3 text-right">Preço</TableHead>
          <TableHead className="w-36 px-3 text-right">Estoque</TableHead>
          <TableHead className="pr-4 pl-3">Nível</TableHead>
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
              {formatCurrency(row.price)}
            </TableCell>

            <TableCell className="px-3 py-3 text-right">
              <StockEditor
                variantId={row.variantId}
                productId={row.productId}
                stock={row.stock}
                stockManaged={row.stockManaged}
                label={rowLabel(row)}
              />
            </TableCell>

            <TableCell className="py-3 pr-4 pl-3">
              <StockLevelBadge level={row.level} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
