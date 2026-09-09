'use client';

import * as React from 'react';
import Link from 'next/link';

import { URGENCY_TEXT, daysOfStockTone } from '@/components/operations/operations-options';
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
import { formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { RestockRow } from '@/types/api';

/*
 * Produto em cima, variações embaixo — e a ordem por urgência intacta.
 *
 * A lista de reposição é uma FILA: primeiro o que acaba antes. Agrupar por
 * produto reordenando os grupos jogaria fora justamente isso, então o produto
 * entra na posição da variação mais urgente dele e as outras vêm abaixo. Ver
 * `components/shared/product-group.tsx`.
 *
 * O cabeçalho do grupo soma o custo estimado das SUGESTÕES daquele produto,
 * porque é o número com que se faz um pedido de compra: "essa camiseta, R$ 340".
 *
 * Orçamento de colunas, medido contra o wrapper de scroll (ver `@container/table`
 * em `ui/table`).
 */
const SOLD_COLUMN = 'hidden @min-[780px]/table:table-cell';
const SKU_COLUMN = 'hidden @min-[1120px]/table:table-cell';

const COLUMN_COUNT = 7;

interface RestockTableProps {
  rows: RestockRow[];
  lookbackDays: number;
}

export function RestockTable({ rows, lookbackDays }: RestockTableProps) {
  const groups = React.useMemo(() => groupByProduct(rows), [rows]);
  const { collapsed, toggle } = useCollapsedProducts();

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-11">Variação</TableHead>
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
        {groups.map((group) => {
          const isCollapsed = collapsed.includes(group.productId);
          const groupCost = sumSuggestedCost(group.rows);
          const groupUnits = group.rows.reduce((sum, row) => sum + row.suggestedQuantity, 0);

          return (
            <React.Fragment key={group.productId}>
              <ProductGroupHeader
                group={group}
                colSpan={COLUMN_COUNT}
                collapsed={isCollapsed}
                onToggle={() => toggle(group.productId)}
                aside={
                  <span className="tabular text-muted-foreground">
                    {formatNumber(groupUnits)} {groupUnits === 1 ? 'peça' : 'peças'}
                    {groupCost === null ? '' : ` · ${formatCurrency(groupCost)}`}
                  </span>
                }
              />

              {isCollapsed
                ? null
                : group.rows.map((row) => {
                    const tone = daysOfStockTone(row.daysOfStock);
                    const lineCost =
                      row.costPrice === null ? null : row.suggestedQuantity * row.costPrice;

                    return (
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
                          <span
                            className="block max-w-44 truncate"
                            title={row.sku ?? undefined}
                          >
                            {row.sku ?? '—'}
                          </span>
                        </TableCell>

                        <TableCell className="tabular px-3 py-3 text-right">
                          {formatNumber(row.stock)}
                        </TableCell>

                        <TableCell
                          className={cn(
                            'tabular px-3 py-3 text-right text-muted-foreground',
                            SOLD_COLUMN,
                          )}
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
                              className={cn(
                                'tabular font-display text-lg leading-none',
                                URGENCY_TEXT[tone],
                              )}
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
            </React.Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * O custo de repor este produto, ou null quando falta custo em alguma variação.
 *
 * Somar só o que tem custo daria um total mais bonito e menor do que a compra
 * real vai custar — e o operador levaria esse número para o fornecedor.
 */
function sumSuggestedCost(rows: readonly RestockRow[]): number | null {
  let total = 0;

  for (const row of rows) {
    if (row.costPrice === null) return null;
    total += row.suggestedQuantity * row.costPrice;
  }

  return total;
}
