import type { Metadata } from 'next';
import Link from 'next/link';
import { Boxes, Package, SearchX, TriangleAlert } from 'lucide-react';

import { ProductFilters } from '@/components/products/product-filters';
import { ProductsTable } from '@/components/products/products-table';
import {
  parsePageParam,
  parseProductSort,
  parseProductStatus,
  parseStockLevel,
} from '@/components/products/product-filter-options';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import {
  TablePagination,
  TableShell,
  TableToolbar,
} from '@/components/shared/data-table-shell';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { Paginated, ProductListItem } from '@/types/api';

export const metadata: Metadata = {
  title: 'Produtos',
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const page = parsePageParam(first(params.page));
  const search = first(params.search)?.trim() ?? '';
  const status = parseProductStatus(first(params.status));
  const stock = parseStockLevel(first(params.stock));
  const sort = parseProductSort(first(params.sort));

  const hasFilters = Boolean(search || status || stock);

  let data: Paginated<ProductListItem> | null = null;
  let loadError: string | null = null;

  try {
    data = await apiFetch<Paginated<ProductListItem>>(
      `/products${buildQuery({ page, search, status, stock, sort })}`,
    );
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível carregar os produtos.';
  }

  return (
    <>
      <PageHeader
        title="Produtos"
        description={
          data
            ? `${formatNumber(data.total)} ${data.total === 1 ? 'produto' : 'produtos'} no catálogo — preços, estoque e variações.`
            : 'Catálogo da loja — preços, estoque e variações.'
        }
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/inventory">
            <Boxes />
            Ver estoque
          </Link>
        </Button>
      </PageHeader>

      {loadError ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar os produtos"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/products">Tentar novamente</Link>
            </Button>
          }
        />
      ) : !data ? null : (
        <TableShell>
          <TableToolbar>
            <SearchInput placeholder="Buscar por nome ou SKU" />
            <ProductFilters status={status} stock={stock} sort={sort} />
          </TableToolbar>

          {data.items.length === 0 ? (
            hasFilters ? (
              <EmptyState
                className="border-0"
                icon={<SearchX />}
                title="Nenhum resultado para esses filtros"
                description="Tente outra busca ou volte para o catálogo completo."
                action={
                  <Button variant="outline" asChild>
                    <Link href="/products">Limpar filtros</Link>
                  </Button>
                }
              />
            ) : (
              <EmptyState
                className="border-0"
                icon={<Package />}
                title="Nenhum produto por aqui ainda"
                description="Assim que a loja for sincronizada, o catálogo completo aparece nesta página."
                action={
                  <Button variant="outline" asChild>
                    <Link href="/settings">Conectar a loja</Link>
                  </Button>
                }
              />
            )
          ) : (
            <>
              <ProductsTable products={data.items} />
              <TablePagination
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                perPage={data.perPage}
              />
            </>
          )}
        </TableShell>
      )}
    </>
  );
}
