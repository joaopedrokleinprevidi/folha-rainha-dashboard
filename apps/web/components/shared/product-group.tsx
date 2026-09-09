'use client';

import * as React from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';

import { ProductThumbnail } from '@/components/products/product-thumbnail';
import { TableCell, TableRow } from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Produto em cima, variações embaixo — nas telas que são FILA DE TRABALHO.
 *
 * A fila de custos pagina por produto, porque lá a pergunta é "quais produtos
 * ainda faltam". Estoque, reposição e capital parado são outra coisa: a ordem é
 * por urgência (o esgotado antes do baixo, o mais parado antes do menos), e essa
 * ordem é o valor inteiro da tela. Paginar por produto a destruiria — a página 1
 * deixaria de ser "o que resolver primeiro".
 *
 * Então aqui o agrupamento é só de APRESENTAÇÃO: as variações continuam sendo a
 * unidade da lista e da ordenação, e o produto aparece uma vez em cima das suas,
 * na posição da primeira delas. É o que tira a repetição de ver a mesma camiseta
 * quatro vezes seguidas, sem inventar um agregado que não é verdade.
 *
 * Por isso também não existe total no cabeçalho do grupo além da CONTAGEM do que
 * casou com o filtro: dizer "4 variações" quando o filtro trouxe 4 de 12 seria a
 * mentira fácil desta tela.
 */

export interface ProductGroupRow {
  productId: string;
  productName: string;
  imageUrl: string | null;
}

export interface ProductGroup<T extends ProductGroupRow> {
  productId: string;
  productName: string;
  imageUrl: string | null;
  rows: T[];
}

/**
 * Agrupa preservando a ordem de PRIMEIRA APARIÇÃO.
 *
 * Ordenar os grupos por qualquer outra coisa reordenaria a fila, que é
 * exatamente o que não se pode fazer: o produto entra na posição da variação
 * mais urgente dele.
 */
export function groupByProduct<T extends ProductGroupRow>(rows: readonly T[]): ProductGroup<T>[] {
  const groups: ProductGroup<T>[] = [];
  const byId = new Map<string, ProductGroup<T>>();

  for (const row of rows) {
    const existing = byId.get(row.productId);
    if (existing) {
      existing.rows.push(row);
      continue;
    }

    const group: ProductGroup<T> = {
      productId: row.productId,
      productName: row.productName,
      imageUrl: row.imageUrl,
      rows: [row],
    };
    byId.set(row.productId, group);
    groups.push(group);
  }

  return groups;
}

/** Quais produtos estão recolhidos. Aberto é o padrão: é uma fila para agir. */
export function useCollapsedProducts() {
  const [collapsed, setCollapsed] = React.useState<string[]>([]);

  const toggle = React.useCallback((productId: string) => {
    setCollapsed((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    );
  }, []);

  return { collapsed, toggle, setCollapsed };
}

interface ProductGroupHeaderProps {
  group: ProductGroup<ProductGroupRow>;
  colSpan: number;
  collapsed: boolean;
  onToggle: () => void;
  /** Texto curto à direita — o que aquele grupo custa, deve ou vale. */
  aside?: React.ReactNode;
}

export function ProductGroupHeader({
  group,
  colSpan,
  collapsed,
  onToggle,
  aside,
}: ProductGroupHeaderProps) {
  const count = group.rows.length;

  return (
    <TableRow className="border-b-0 bg-muted/40 hover:bg-muted/50">
      <TableCell colSpan={colSpan} className="py-2 pr-4 pl-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Abrir' : 'Recolher'} ${group.productName}`}
            className="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <ChevronDown
              className={cn('size-4 transition-transform', collapsed && '-rotate-90')}
              aria-hidden
            />
          </button>

          {/* Decorativa: o link ao lado já nomeia o produto, e o botão de
              recolher também. Repetir o nome no alt fazia um leitor de tela
              anunciar a mesma camiseta três vezes por linha. */}
          <ProductThumbnail src={group.imageUrl} alt="" />

          <Link
            href={`/products/${group.productId}`}
            title={group.productName}
            className="min-w-0 flex-1 truncate text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {group.productName}
          </Link>

          <span className="tabular shrink-0 text-xs text-muted-foreground">
            {formatNumber(count)} {count === 1 ? 'variação' : 'variações'}
          </span>

          {aside ? <span className="shrink-0 text-xs">{aside}</span> : null}
        </div>
      </TableCell>
    </TableRow>
  );
}
