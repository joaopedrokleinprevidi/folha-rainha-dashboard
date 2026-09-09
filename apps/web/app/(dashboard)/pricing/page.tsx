import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CreditCard,
  Handshake,
  Layers,
  Package,
  PackageSearch,
  Percent,
  SlidersHorizontal,
  Tags,
  TrendingUp,
  Wallet,
} from 'lucide-react';

import { PaymentMethodTable } from '@/components/pricing/payment-method-table';
import { PricingFilters } from '@/components/pricing/pricing-filters';
import {
  CostCoverageBanner,
  UnappliedFiltersNote,
} from '@/components/pricing/pricing-notices';
import {
  DEFAULT_PRODUCT_PROFIT_SORT,
  describePeriod,
  formatPercentValue,
  formatPoints,
  isProductProfitSort,
  pricingApiParams,
  readPageParam,
  readPricingFilters,
  singleParam,
  unappliedFilters,
  type SearchParams,
} from '@/components/pricing/pricing-options';
import { ProductProfitSort } from '@/components/pricing/product-profit-sort';
import { ProductProfitTable } from '@/components/pricing/product-profit-table';
import { ProfitWaterfall } from '@/components/pricing/profit-waterfall';
import { RefreshButton } from '@/components/pricing/refresh-button';
import {
  TablePagination,
  TableShell,
  TableToolbar,
} from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { apiFetch, apiFetchOrNull, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type {
  Paginated,
  PricingOverview,
  ProductListItem,
  ProductProfitRow,
} from '@/types/api';

export const metadata: Metadata = {
  title: 'Precificação e lucro',
  description:
    'Receita, custo da mercadoria, taxas, comissões e ajustes — o caminho completo até o lucro líquido.',
};

/** Rows of the product table. Short on purpose: this screen is a story, not a dump. */
const PRODUCTS_PER_PAGE = 10;

/** One page of the catalog is enough to fill the category filter. */
const CATEGORY_SAMPLE = 100;

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const filters = readPricingFilters(params);
  const sortParam = singleParam(params, 'sort');
  const sort = isProductProfitSort(sortParam) ? sortParam : DEFAULT_PRODUCT_PROFIT_SORT;

  const apiParams = pricingApiParams(filters);

  const [overview, products, catalog] = await Promise.all([
    apiFetch<PricingOverview>(`/pricing/overview${buildQuery(apiParams)}`),
    apiFetch<Paginated<ProductProfitRow>>(
      `/pricing/products${buildQuery({
        ...apiParams,
        sort,
        page: readPageParam(params),
        perPage: PRODUCTS_PER_PAGE,
      })}`,
    ),
    // Only to populate the category filter, so a failure here must not take the
    // whole panel down with it.
    apiFetchOrNull<Paginated<ProductListItem>>(
      `/products${buildQuery({ perPage: CATEGORY_SAMPLE })}`,
    ),
  ]);

  const { current, previous, changes, definitions } = overview;

  return (
    <div>
      <PageHeader
        title="Precificação e lucro"
        description={`${describePeriod(
          filters.range,
          overview.range.start,
          overview.range.end,
        )} · ${formatNumber(overview.ordersConsidered)} ${
          overview.ordersConsidered === 1 ? 'pedido considerado' : 'pedidos considerados'
        }`}
      >
        {/*
          Entrada fixa, e não condicional.
          Os três links que existiam para /pricing/costs só apareciam quando
          FALTAVA custo — o banner de aviso, o alerta do resultado do mês e o
          "—" da coluna de custo na reposição. Numa loja com tudo cadastrado os
          três somem juntos e a tela de cadastro fica alcançável só por URL, o
          que é exatamente a loja em que o dono foi procurar e não achou.
        */}
        <Button asChild variant="outline" size="sm">
          <Link href="/pricing/costs">
            <Tags aria-hidden />
            Custos dos produtos
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/pricing/cost-rules">
            <Layers aria-hidden />
            Regras de custo
          </Link>
        </Button>
        <RefreshButton />
      </PageHeader>

      <div className="mb-6 rounded-xl border bg-card p-3 shadow-xs">
        <PricingFilters
          range={filters.range}
          from={filters.from}
          to={filters.to}
          categories={distinctCategories(catalog?.items ?? [])}
        />
        <UnappliedFiltersNote filters={unappliedFilters(filters)} />
      </div>

      <CostCoverageBanner
        coverage={current.costCoverage}
        ordersMissingCost={overview.ordersMissingCost}
        ordersConsidered={overview.ordersConsidered}
        variantsMissingCost={overview.variantsMissingCost}
      />

      {/* `*:min-w-0` is load-bearing: grid items default to min-width:auto, so a
          card holding a long value refuses to shrink and pushes the page
          sideways on a phone. */}
      <section className="grid gap-4 *:min-w-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <MetricCard
          label="Receita líquida"
          value={formatCurrency(current.netRevenue)}
          change={changes.netRevenue}
          hint={definitions.netRevenue}
          icon={<Wallet />}
          footnote={`antes ${formatCurrency(previous.netRevenue)}`}
        />
        <MetricCard
          label="CMV"
          value={formatCurrency(current.cogs)}
          hint={definitions.cogs}
          icon={<Package />}
          footnote={`antes ${formatCurrency(previous.cogs)}`}
        />
        <MetricCard
          label="Taxas"
          value={formatCurrency(current.paymentFee)}
          hint={definitions.paymentFee}
          icon={<CreditCard />}
          footnote={`antes ${formatCurrency(previous.paymentFee)}`}
        />
        <MetricCard
          label="Comissões"
          value={formatCurrency(current.commissions)}
          hint={definitions.commissions}
          icon={<Handshake />}
          footnote={`antes ${formatCurrency(previous.commissions)}`}
        />
        <MetricCard
          label="Ajustes"
          value={formatCurrency(current.adjustments)}
          hint={definitions.adjustments}
          icon={<SlidersHorizontal />}
          footnote={
            current.adjustments < 0
              ? 'crédito: entrou dinheiro de volta'
              : `antes ${formatCurrency(previous.adjustments)}`
          }
        />
        <MetricCard
          label="Lucro líquido"
          value={formatCurrency(current.netProfit)}
          change={changes.netProfit}
          hint={definitions.netProfit}
          icon={<TrendingUp />}
          footnote={`antes ${formatCurrency(previous.netProfit)}`}
        />
        <MetricCard
          label="Margem"
          value={formatPercentValue(current.marginPercent)}
          hint={definitions.marginPercent}
          icon={<Percent />}
          // Deliberately not a percentage change: the honest comparison between
          // two percentages is the difference in percentage points.
          footnote={
            changes.marginPercent === null
              ? `antes ${formatPercentValue(previous.marginPercent)}`
              : `${formatPoints(changes.marginPercent)} · antes ${formatPercentValue(
                  previous.marginPercent,
                )}`
          }
        />
      </section>

      <section className="mt-6 grid items-start gap-6 *:min-w-0 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Da receita ao lucro</CardTitle>
            <CardDescription>
              Cada barra mostra quanto sobra do faturamento depois da dedução da linha.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overview.ordersConsidered === 0 ? (
              <EmptyState
                className="border-0 py-10"
                icon={<PackageSearch />}
                title="Nenhum pedido pago no período"
                description="Escolha outro período ou aguarde a próxima sincronização."
              />
            ) : (
              <ProfitWaterfall breakdown={current} definitions={definitions} />
            )}
          </CardContent>
        </Card>

        <Card className="gap-4 xl:col-span-2">
          <CardHeader>
            <CardTitle>Por meio de pagamento</CardTitle>
            <CardDescription>
              Quanto cada canal de recebimento custou de verdade no período.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <PaymentMethodTable rows={overview.byPaymentMethod} />
          </CardContent>
        </Card>
      </section>

      <section className="mt-6">
        <TableShell>
          <TableToolbar>
            <div className="min-w-0">
              <p className="font-display text-base text-foreground">Lucro por produto</p>
              <p className="text-xs text-muted-foreground">
                Margem bruta: receita menos o custo da mercadoria, e nada mais. Não desconta
                taxa de pagamento, comissão nem custos por regra — por isso é maior que a
                margem do topo da tela.
              </p>
            </div>
            <ProductProfitSort value={sort} />
          </TableToolbar>

          {products.items.length > 0 ? (
            <>
              <ProductProfitTable rows={products.items} />
              <TablePagination
                page={products.page}
                totalPages={products.totalPages}
                total={products.total}
                perPage={products.perPage}
              />
            </>
          ) : (
            <EmptyState
              className="border-0"
              icon={<PackageSearch />}
              title="Nenhum produto vendido no período"
              description="Ajuste o período acima para ver o lucro por produto."
              action={
                <Button asChild variant="outline">
                  <Link href="/pricing">Limpar filtros</Link>
                </Button>
              }
            />
          )}
        </TableShell>
      </section>
    </div>
  );
}

/** The categories present in the sampled catalog, in pt-BR order. */
function distinctCategories(products: ProductListItem[]): string[] {
  const names = new Set<string>();
  for (const product of products) {
    for (const category of product.categories) {
      const name = category.trim();
      if (name) names.add(name);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}
