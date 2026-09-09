'use client';

import * as React from 'react';

import { Money } from '@/components/shared/money';
import {
  ProductGroupHeader,
  groupByProduct,
  useCollapsedProducts,
} from '@/components/shared/product-group';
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

/*
 * Produto em cima, variações embaixo — e a ordem por dinheiro parado intacta.
 *
 * A lista é ordenada pelo capital que está preso em cada variação, e essa ordem
 * é a resposta da tela. O produto entra na posição da variação que prende mais e
 * as outras vêm abaixo. Ver `components/shared/product-group.tsx`.
 *
 * O cabeçalho soma o valor parado nas variações DAQUELE grupo que apareceram na
 * lista — não do produto inteiro. Um produto com um tamanho parado e três
 * girando não tem todo o seu estoque paralisado, e dizer o contrário faria o
 * operador liquidar peça que vende.
 */
const SKU_COLUMN = 'hidden @min-[1040px]/table:table-cell';

const COLUMN_COUNT = 5;

export function DeadStockTable({ rows }: { rows: DeadStockRow[] }) {
  const groups = React.useMemo(() => groupByProduct(rows), [rows]);
  const { collapsed, toggle } = useCollapsedProducts();

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-11">Variação</TableHead>
          <TableHead className={cn('px-3', SKU_COLUMN)}>SKU</TableHead>
          <TableHead className="px-3 text-right">Estoque</TableHead>
          <TableHead className="px-3 text-right">Valor parado</TableHead>
          <TableHead className="px-3">Última venda</TableHead>
          <TableHead className="pr-4 pl-3 text-right">Dias sem vender</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((group) => {
          const isCollapsed = collapsed.includes(group.productId);
          const tiedUp = group.rows.reduce((sum, row) => sum + row.tiedUpValue, 0);

          return (
            <React.Fragment key={group.productId}>
              <ProductGroupHeader
                group={group}
                colSpan={COLUMN_COUNT + 1}
                collapsed={isCollapsed}
                onToggle={() => toggle(group.productId)}
                aside={
                  <span className="tabular font-medium text-foreground">
                    <Money value={tiedUp} /> parados
                  </span>
                }
              />

              {isCollapsed
                ? null
                : group.rows.map((row) => (
                    <TableRow key={row.variantId}>
                      <TableCell className="py-3 pr-3 pl-11">
                        <span
                          className="block max-w-60 truncate text-sm text-foreground"
                          title={row.variantName ?? undefined}
                        >
                          {row.variantName ?? 'Única'}
                        </span>
                      </TableCell>

                      <TableCell
                        className={cn('tabular px-3 py-3 text-muted-foreground', SKU_COLUMN)}
                      >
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
                            row.costPrice === null
                              ? 'underline decoration-dotted underline-offset-4'
                              : ''
                          }
                        />
                        {row.costPrice === null ? (
                          <span className="block text-[11px] text-muted-foreground">
                            a preço de venda
                          </span>
                        ) : null}
                      </TableCell>

                      <TableCell className="px-3 py-3 text-muted-foreground">
                        {row.lastSoldAt ? (
                          <span title={formatDate(row.lastSoldAt)}>
                            {formatRelative(row.lastSoldAt)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">nunca vendida</span>
                        )}
                      </TableCell>

                      <TableCell className="px-3 py-3 pr-4 text-right">
                        <span className="tabular font-display text-lg leading-none text-foreground">
                          {row.daysSinceLastSale === null
                            ? '—'
                            : formatNumber(row.daysSinceLastSale)}
                          {row.daysSinceLastSale === null ? null : (
                            <span className="ml-1 text-xs font-normal">d</span>
                          )}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
            </React.Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
