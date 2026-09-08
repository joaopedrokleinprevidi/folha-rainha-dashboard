import type { Metadata } from 'next';
import Link from 'next/link';
import { Boxes, PackageCheck, PackageX, SearchX, TriangleAlert, Wallet } from 'lucide-react';

import { InventoryLevelTabs } from '@/components/inventory/inventory-level-tabs';
import { InventoryTable } from '@/components/inventory/inventory-table';
import { parsePageParam, parseStockLevel } from '@/components/products/product-filter-options';
import {
  TablePagination,
  TableShell,
  TableToolbar,
} from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { InventoryResponse } from '@/types/api';

export const metadata: Metadata = {
  title: 'Estoque',
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const page = parsePageParam(first(params.page));
  const search = first(params.search)?.trim() ?? '';
  const level = parseStockLevel(first(params.level));

  const hasFilters = Boolean(search || level);

  let data: InventoryResponse | null = null;
  let loadError: string | null = null;

  try {
    data = await apiFetch<InventoryResponse>(`/inventory${buildQuery({ page, search, level })}`);
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível carregar o estoque.';
  }

  return (
    <>
      <PageHeader
        title="Estoque"
        description={
          data
            ? `Ajuste as quantidades por variação. Estoque baixo: ${formatNumber(
                data.lowStockThreshold,
              )} ${data.lowStockThreshold === 1 ? 'unidade' : 'unidades'} ou menos.`
            : 'Ajuste as quantidades por variação.'
        }
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/products">
            <Boxes />
            Ver produtos
          </Link>
        </Button>
      </PageHeader>

      {loadError ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar o estoque"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/inventory">Tentar novamente</Link>
            </Button>
          }
        />
      ) : !data ? null : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Sem estoque"
              value={formatNumber(data.summary.outOfStock)}
              icon={<PackageX />}
              footnote="variações zeradas"
            />
            <MetricCard
              label="Estoque baixo"
              value={formatNumber(data.summary.lowStock)}
              icon={<TriangleAlert />}
              footnote={`${formatNumber(data.lowStockThreshold)} ou menos`}
            />
            <MetricCard
              label="Em estoque"
              value={formatNumber(data.summary.inStock)}
              icon={<PackageCheck />}
              footnote={`${formatNumber(data.summary.totalUnits)} unidades`}
            />
            <MetricCard
              label="Valor em estoque"
              value={formatCurrency(data.summary.stockValueAtCost)}
              icon={<Wallet />}
              hint={`Estoque x custo. A preço de venda: ${formatCurrency(
                data.summary.stockValueAtPrice,
              )}.`}
              footnote="a custo"
            />
          </div>

          <TableShell>
            <TableToolbar>
              <SearchInput placeholder="Buscar por produto, variante ou SKU" />
              <InventoryLevelTabs
                level={level}
                counts={{
                  OUT_OF_STOCK: data.summary.outOfStock,
                  LOW_STOCK: data.summary.lowStock,
                  IN_STOCK: data.summary.inStock,
                }}
              />
            </TableToolbar>

            {data.items.length === 0 ? (
              hasFilters ? (
                <EmptyState
                  className="border-0"
                  icon={<SearchX />}
                  title="Nenhum resultado para esses filtros"
                  description="Tente outra busca ou volte para a lista completa de variações."
                  action={
                    <Button variant="outline" asChild>
                      <Link href="/inventory">Limpar filtros</Link>
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  className="border-0"
                  icon={<Boxes />}
                  title="Nenhuma variação em estoque"
                  description="Assim que os produtos forem sincronizados, cada variação aparece aqui com a quantidade disponível."
                  action={
                    <Button variant="outline" asChild>
                      <Link href="/settings">Conectar a loja</Link>
                    </Button>
                  }
                />
              )
            ) : (
              <>
                <InventoryTable rows={data.items} />
                <TablePagination
                  page={data.page}
                  totalPages={data.totalPages}
                  total={data.total}
                  perPage={data.perPage}
                />
              </>
            )}
          </TableShell>
        </>
      )}
    </>
  );
}
