import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, TriangleAlert } from 'lucide-react';

import { CostEditor } from '@/components/pricing/cost-editor';
import {
  readPageParam,
  singleParam,
  type SearchParams,
} from '@/components/pricing/pricing-options';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { CostsResponse } from '@/types/api';

export const metadata: Metadata = {
  title: 'Custos dos produtos',
  description:
    'Cadastro em lote do custo de cada variação — sem ele não existe lucro, só faturamento.',
};

/**
 * Conta PRODUTOS, não variações.
 *
 * Vinte e cinco produtos são umas noventa variações na loja da Folha Rainha,
 * ou seja uma sessão de digitação inteira por página, e ainda cabem num único
 * PATCH junto com a folga do `MAX_COST_UPDATES`. Paginar por variação era o que
 * impedia o accordion: a virada de página partia um produto ao meio e o mesmo
 * produto aparecia em duas páginas, cada uma com um total que não era verdade.
 */
const PER_PAGE = 25;

export default async function PricingCostsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const search = singleParam(params, 'search') ?? '';
  const missingParam = singleParam(params, 'missing');

  // The work list is the default view: what is missing is what needs typing.
  const missing = missingParam !== 'false' && missingParam !== '0';

  /** True quando o filtro foi solto sozinho por não haver nada faltando. */
  let showingAll = false;

  const query = buildQuery({
    page: readPageParam(params),
    perPage: PER_PAGE,
    search: search || undefined,
    missing: missing ? 'true' : undefined,
  });

  let data: CostsResponse | null = null;
  let errorMessage: string | null = null;

  try {
    data = await apiFetch<CostsResponse>(`/pricing/costs${query}`);

    // A fila de trabalho vazia é uma boa notícia, mas mostrá-la como tela vazia
    // faz a ferramenta de cadastro se apresentar como uma tela que não cadastra
    // nada — e essa é exatamente a loja em que o dono foi procurar onde
    // precificar. Sem nada faltando, a tela cai para o catálogo inteiro.
    if (missing && data.total === 0) {
      data = await apiFetch<CostsResponse>(
        `/pricing/costs${buildQuery({
          page: readPageParam(params),
          perPage: PER_PAGE,
          search: search || undefined,
        })}`,
      );
      showingAll = true;
    }
  } catch (error) {
    // Anything that is not an API error — a redirect to /login above all — has
    // to keep bubbling.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar os custos.';
  }

  const summary = data?.summary;
  const covered =
    summary && summary.total > 0 ? Math.round((summary.withCost / summary.total) * 100) : 0;

  return (
    <div>
      <PageHeader
        title="Custos dos produtos"
        description="Sem custo cadastrado o CMV entra como zero e o lucro fica superestimado. Preencha, salve tudo de uma vez e volte ao painel."
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/pricing">
            <ArrowLeft aria-hidden />
            Voltar ao lucro
          </Link>
        </Button>
      </PageHeader>

      {summary ? (
        <div className="mb-6 rounded-xl border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm text-foreground">
              <span className="tabular font-display text-xl">
                {formatNumber(summary.withCost)}
              </span>{' '}
              <span className="text-muted-foreground">
                de {formatNumber(summary.total)}{' '}
                {summary.total === 1 ? 'variação com custo' : 'variações com custo'}
              </span>
            </p>
            <p className="tabular text-sm text-muted-foreground">
              {summary.withoutCost === 0
                ? 'Tudo cadastrado'
                : `${formatNumber(summary.withoutCost)} ${
                    summary.withoutCost === 1 ? 'falta' : 'faltam'
                  }`}
            </p>
          </div>
          <div
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={covered}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Variações com custo cadastrado"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${covered}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Cada página traz os produtos mais vendidos nos últimos 90 dias primeiro — é por
            onde o lucro mais muda. Abra o produto para acertar uma variação específica.
          </p>
        </div>
      ) : null}

      {errorMessage || !data ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar os custos"
          description={errorMessage ?? 'Tente novamente em alguns instantes.'}
          action={
            <Button asChild variant="outline">
              <Link href="/pricing/costs">Tentar novamente</Link>
            </Button>
          }
        />
      ) : (
        <CostEditor
          data={sortByDemand(data)}
          search={search}
          missing={missing && !showingAll}
        />
      )}
    </div>
  );
}

/**
 * Highest impact first.
 *
 * `GET /pricing/costs` orders by product name and paginates in SQL, and it has
 * no sort parameter to ask for anything else, so this reorders the page in
 * hand — within a page, never across them. With the default "somente sem
 * custo" filter a store's whole work list usually fits in one page, which is
 * exactly when the ordering matters most.
 */
function sortByDemand(data: CostsResponse): CostsResponse {
  const items = [...data.items].sort(
    (a, b) =>
      b.unitsSold90d - a.unitsSold90d ||
      b.variantsWithoutCost - a.variantsWithoutCost ||
      a.productName.localeCompare(b.productName, 'pt-BR'),
  );

  return { ...data, items };
}
