import type { Metadata } from 'next';
import Link from 'next/link';
import { Boxes, Hourglass, PackageCheck, TriangleAlert, Wallet } from 'lucide-react';

import { DeadStockControls } from '@/components/operations/dead-stock-controls';
import { DeadStockTable } from '@/components/operations/dead-stock-table';
import {
  DEAD_STOCK_THRESHOLD_OPTIONS,
  parseOptionalChoice,
  readPage,
  readParam,
  dayLabel,
  type SearchParams,
} from '@/components/operations/operations-options';
import {
  TablePagination,
  TableShell,
  TableToolbar,
} from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { DeadStockResponse } from '@/types/api';

export const metadata: Metadata = {
  title: 'Estoque parado',
  description:
    'Variações que não vendem há tempo demais e quanto capital elas seguram na prateleira.',
};

export default async function DeadStockPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const page = readPage(params);
  const thresholdDays = parseOptionalChoice(
    readParam(params, 'thresholdDays'),
    DEAD_STOCK_THRESHOLD_OPTIONS,
  );

  let data: DeadStockResponse | null = null;
  let loadError: string | null = null;

  try {
    data = await apiFetch<DeadStockResponse>(
      `/operations/dead-stock${buildQuery({ page, thresholdDays })}`,
    );
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível carregar o estoque parado.';
  }

  return (
    <>
      <PageHeader
        title="Estoque parado"
        description={
          data
            ? `Variações com estoque que não vendem há ${dayLabel(data.thresholdDays)}. O valor parado usa o custo quando existe e o preço de venda quando não existe.`
            : 'Variações com estoque que não vendem há tempo demais.'
        }
      >
        <DeadStockControls
          thresholdDays={thresholdDays}
          // Only meaningful while the URL carries no override: then the applied
          // threshold IS the store's setting.
          storeThresholdDays={thresholdDays === undefined ? (data?.thresholdDays ?? null) : null}
        />
      </PageHeader>

      {loadError ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar o estoque parado"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/dead-stock">Tentar novamente</Link>
            </Button>
          }
        />
      ) : !data ? null : (
        <>
          <div className="mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2">
            <MetricCard
              label="Valor parado"
              value={formatCurrency(data.totalTiedUpValue)}
              icon={<Wallet />}
              hint="Estoque x custo de cada variação parada — ou x preço de venda quando não há custo cadastrado."
              footnote={`somando as ${formatNumber(data.total)} ${
                data.total === 1 ? 'variação' : 'variações'
              }`}
            />
            <MetricCard
              label="Variações paradas"
              value={formatNumber(data.total)}
              icon={<Hourglass />}
              footnote={`sem vender há ${dayLabel(data.thresholdDays)}`}
            />
          </div>

          <TableShell>
            <TableToolbar>
              <p className="text-xs text-muted-foreground">
                Ordenado pelo capital preso: o maior valor parado primeiro.
              </p>
              <Button variant="outline" size="sm" asChild>
                <Link href="/inventory">
                  <Boxes />
                  Ver o estoque completo
                </Link>
              </Button>
            </TableToolbar>

            {data.items.length === 0 ? (
              <EmptyState
                className="border-0"
                icon={<PackageCheck />}
                title="Nenhum estoque parado"
                description={`Todas as variações com estoque venderam alguma coisa nos últimos ${dayLabel(
                  data.thresholdDays,
                )}. Reduza a janela para olhar mais de perto.`}
                action={
                  <Button variant="outline" asChild>
                    <Link href="/restock">Ver o que repor</Link>
                  </Button>
                }
              />
            ) : (
              <>
                <DeadStockTable rows={data.items} />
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
