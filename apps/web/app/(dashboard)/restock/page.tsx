import type { Metadata } from 'next';
import Link from 'next/link';
import { Coins, PackageCheck, PackagePlus, TriangleAlert } from 'lucide-react';

import {
  DEFAULT_RESTOCK_COVER,
  DEFAULT_RESTOCK_LOOKBACK,
  RESTOCK_COVER_OPTIONS,
  RESTOCK_LIMIT,
  RESTOCK_LOOKBACK_OPTIONS,
  parseChoice,
  readParam,
  type SearchParams,
} from '@/components/operations/operations-options';
import { RestockControls } from '@/components/operations/restock-controls';
import { RestockTable } from '@/components/operations/restock-table';
import { TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { RestockResponse } from '@/types/api';

export const metadata: Metadata = {
  title: 'Reposição',
  description:
    'O que comprar agora: velocidade de venda por variação, dias de estoque restantes e a quantidade sugerida.',
};

export default async function RestockPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const lookbackDays = parseChoice(
    readParam(params, 'lookbackDays'),
    RESTOCK_LOOKBACK_OPTIONS,
    DEFAULT_RESTOCK_LOOKBACK,
  );
  const coverDays = parseChoice(
    readParam(params, 'coverDays'),
    RESTOCK_COVER_OPTIONS,
    DEFAULT_RESTOCK_COVER,
  );

  let data: RestockResponse | null = null;
  let loadError: string | null = null;

  try {
    data = await apiFetch<RestockResponse>(
      `/operations/restock${buildQuery({ lookbackDays, coverDays, limit: RESTOCK_LIMIT })}`,
    );
  } catch (error) {
    // Anything that is not an API error — the redirect to /login above all —
    // has to keep bubbling.
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível calcular a reposição.';
  }

  const suggestedUnits = data?.items.reduce((sum, row) => sum + row.suggestedQuantity, 0) ?? 0;
  const withoutCost = data?.items.filter((row) => row.costPrice === null).length ?? 0;

  return (
    <>
      <PageHeader
        title="O que repor"
        description={`Vendas dos últimos ${lookbackDays} dias divididas por dia, aplicadas ao estoque atual: cada linha mostra por quantos dias ainda dá e quanto comprar para cobrir ${coverDays} dias.`}
      >
        <RestockControls lookbackDays={lookbackDays} coverDays={coverDays} />
      </PageHeader>

      {loadError ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível calcular a reposição"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/restock">Tentar novamente</Link>
            </Button>
          }
        />
      ) : !data ? null : (
        <>
          <div className="mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-3">
            <MetricCard
              label="Variações para repor"
              value={formatNumber(data.items.length)}
              icon={<PackagePlus />}
              footnote={
                data.items.length === RESTOCK_LIMIT
                  ? `as ${RESTOCK_LIMIT} mais urgentes`
                  : 'com estoque abaixo da cobertura'
              }
            />
            <MetricCard
              label="Unidades sugeridas"
              value={formatNumber(suggestedUnits)}
              icon={<PackageCheck />}
              hint={`Quanto falta para cada variação cobrir ${coverDays} dias no ritmo de venda dos últimos ${lookbackDays} dias.`}
              footnote="somando todas as linhas"
            />
            <MetricCard
              label="Custo estimado"
              value={formatCurrency(data.estimatedCost)}
              icon={<Coins />}
              hint="Quantidade sugerida x custo de cada variação. Variações sem custo cadastrado ficam de fora."
              footnote={
                withoutCost > 0
                  ? `${formatNumber(withoutCost)} ${withoutCost === 1 ? 'variação sem custo' : 'variações sem custo'}`
                  : 'todas as variações com custo'
              }
            />
          </div>

          <TableShell>
            <TableToolbar>
              <p className="text-xs text-muted-foreground">
                Ordenado pela urgência: menos dias de estoque primeiro.
              </p>
              <p className="tabular text-xs text-muted-foreground">
                {formatNumber(data.items.length)}{' '}
                {data.items.length === 1 ? 'variação' : 'variações'}
              </p>
            </TableToolbar>

            {data.items.length === 0 ? (
              <EmptyState
                className="border-0"
                icon={<PackageCheck />}
                title="Nada para repor agora"
                description={`No ritmo dos últimos ${lookbackDays} dias, todas as variações têm estoque para mais de ${coverDays} dias. Aumente a cobertura para enxergar mais longe.`}
                action={
                  <Button variant="outline" asChild>
                    <Link href="/inventory">Ver o estoque completo</Link>
                  </Button>
                }
              />
            ) : (
              <RestockTable rows={data.items} lookbackDays={lookbackDays} />
            )}
          </TableShell>
        </>
      )}
    </>
  );
}
