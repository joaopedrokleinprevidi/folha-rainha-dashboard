'use client';

import * as React from 'react';

import {
  ProductGroupHeader,
  groupByProduct,
  useCollapsedProducts,
} from '@/components/shared/product-group';
import { StockLevelBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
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

/*
 * Produto em cima, variações embaixo.
 *
 * Antes cada linha repetia a foto e o nome do produto, e uma camiseta com quatro
 * tamanhos aparecia quatro vezes seguidas com a mesma miniatura — 326 linhas
 * onde havia 113 produtos. Agora o produto aparece uma vez, na posição da
 * variação mais urgente dele, e as suas variações vêm abaixo.
 *
 * A ordem NÃO muda: continua sendo por urgência (esgotado, depois baixo, depois
 * por unidades restantes), porque é ela que faz a página 1 ser "o que resolver
 * primeiro". Ver `components/shared/product-group.tsx` para o porquê de o
 * agrupamento aqui ser só de apresentação, ao contrário da fila de custos.
 *
 * Orçamento de colunas, medido contra a largura do wrapper de scroll e não da
 * viewport (ver a nota `@container/table` em `ui/table`). Variante, Preço,
 * Estoque e Nível sempre aparecem; o SKU volta quando a tabela ganha espaço.
 */

/** ~1030px com o SKU. */
const SKU_COLUMN = 'hidden @min-[1070px]/table:table-cell';

const COLUMN_COUNT = 5;

export function InventoryTable({ rows }: { rows: InventoryRow[] }) {
  const groups = React.useMemo(() => groupByProduct(rows), [rows]);
  const { collapsed, toggle } = useCollapsedProducts();

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-11">Variante</TableHead>
          <TableHead className={cn('px-3', SKU_COLUMN)}>SKU</TableHead>
          <TableHead className="px-3 text-right">Preço</TableHead>
          <TableHead className="w-36 px-3 text-right">Estoque</TableHead>
          <TableHead className="pr-4 pl-3">Nível</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((group) => {
          const isCollapsed = collapsed.includes(group.productId);
          const worst = worstLevel(group.rows);

          return (
            <React.Fragment key={group.productId}>
              <ProductGroupHeader
                group={group}
                colSpan={COLUMN_COUNT}
                collapsed={isCollapsed}
                onToggle={() => toggle(group.productId)}
                aside={
                  // O pior nível do grupo, e não a soma do estoque: um produto
                  // com 141 peças e um tamanho esgotado não está esgotado, mas
                  // TEM um problema, e é isso que precisa aparecer fechado.
                  worst === 'OUT_OF_STOCK' || worst === 'LOW_STOCK' ? (
                    <StockLevelBadge level={worst} />
                  ) : group.rows.every((row) => !row.stockManaged) ? (
                    <Badge variant="outline">sem controle de estoque</Badge>
                  ) : null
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
            </React.Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

function rowLabel(row: InventoryRow): string {
  return row.variantName ? `${row.productName} — ${row.variantName}` : row.productName;
}

/** A pior notícia do grupo. Esgotado ganha de baixo, que ganha do resto. */
function worstLevel(rows: readonly InventoryRow[]): InventoryRow['level'] | null {
  if (rows.some((row) => row.level === 'OUT_OF_STOCK')) return 'OUT_OF_STOCK';
  if (rows.some((row) => row.level === 'LOW_STOCK')) return 'LOW_STOCK';
  return rows[0]?.level ?? null;
}
