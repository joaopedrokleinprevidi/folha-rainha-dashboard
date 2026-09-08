import type { Metadata } from 'next';
import Link from 'next/link';
import { HandCoins, Receipt, TriangleAlert, Users, Wallet } from 'lucide-react';

import { formatPeriod } from '@/components/partners/commission-labels';
import { PartnerNav } from '@/components/partners/partner-nav';
import { PayoutPeriodSelect } from '@/components/partners/payout-period-select';
import { PayoutsTable, sumPayouts } from '@/components/partners/payouts-table';
import { PrintButton } from '@/components/partners/print-button';
import { TableShell } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { PayoutRow } from '@/types/api';

export const metadata: Metadata = {
  title: 'Pagamentos',
  description: 'A folha de comissões do mês: quanto cada parceiro tem a receber.',
};

/** A year of history is what a payout conversation ever reaches back to. */
const MONTHS_OFFERED = 12;

/** The payout bucket the API stores: "AAAA-MM". */
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

type SearchParams = Record<string, string | string[] | undefined>;

function readPeriod(params: SearchParams): string | undefined {
  const raw = params.period;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed && PERIOD_PATTERN.test(trimmed) ? trimmed : undefined;
}

function toPeriod(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The last `count` months, newest first, for the selector. */
function recentPeriods(count: number, now: Date): string[] {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return Array.from({ length: count }, (_, index) =>
    toPeriod(new Date(Date.UTC(year, month - index, 1))),
  );
}

export default async function PayoutsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const requested = readPeriod(params);

  let rows: PayoutRow[] | null = null;
  let errorMessage: string | null = null;

  try {
    rows = await apiFetch<PayoutRow[]>(`/commissions/payouts${buildQuery({ period: requested })}`);
  } catch (error) {
    // A redirect to /login is not an ApiRequestError — let it through.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar a folha de pagamentos.';
  }

  // Without an explicit ?period the API answers for the current month **in the
  // store's timezone**, which this app cannot compute. The rows carry that
  // decision, so they are the source of truth; the clock here only has to fill
  // the label in when the month came back empty.
  const now = new Date();
  const period = requested ?? rows?.[0]?.period ?? toPeriod(now);
  const offered = recentPeriods(MONTHS_OFFERED, now);
  const periods = offered.includes(period) ? offered : [period, ...offered];

  const totals = sumPayouts(rows ?? []);
  const partnersOwed = (rows ?? []).filter((row) => row.pending + row.approved > 0).length;

  return (
    <div>
      <PageHeader
        title="Pagamentos"
        description="O que a loja deve a cada parceiro no mês. Marque como pago depois de fazer o repasse — o painel não movimenta dinheiro, ele registra."
      >
        <PayoutPeriodSelect periods={periods} value={period} />
        <PrintButton />
      </PageHeader>

      <PartnerNav className="mb-6" />

      {/* On paper the selector is gone, so the month has to be written down. */}
      <p className="mb-4 hidden font-display text-lg text-foreground print:block">
        Folha de comissões · {formatPeriod(period)}
      </p>

      {errorMessage ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar a folha"
          description={errorMessage}
          action={
            <Button asChild variant="outline">
              <Link href="/partners/payouts">Tentar novamente</Link>
            </Button>
          }
        />
      ) : rows && rows.length > 0 ? (
        <>
          <div className="mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total a pagar"
              value={formatCurrency(totals.owed)}
              icon={<HandCoins />}
              hint="Comissões pendentes e aprovadas do mês, somadas. É o valor do repasse."
              footnote={formatPeriod(period)}
            />
            <MetricCard
              label="Comissão do mês"
              value={formatCurrency(totals.commissionTotal)}
              icon={<Receipt />}
              hint="Tudo o que o mês gerou de comissão, incluindo o que já foi pago. Lançamentos cancelados ficam de fora."
            />
            <MetricCard
              label="Receita gerada"
              value={formatCurrency(totals.revenueGenerated)}
              icon={<Wallet />}
              hint="Total dos pedidos que passaram por um cupom de parceiro no mês."
              footnote={`${formatNumber(totals.orders)} ${totals.orders === 1 ? 'pedido' : 'pedidos'}`}
            />
            <MetricCard
              label="Parceiros a pagar"
              value={formatNumber(partnersOwed)}
              icon={<Users />}
              footnote={`de ${formatNumber(rows.length)} com comissão no mês`}
            />
          </div>

          <TableShell>
            <PayoutsTable rows={rows} />
          </TableShell>

          <p className="mt-4 text-xs text-muted-foreground">
            Cada parceiro abre o extrato do mês com as vendas que geraram a comissão — é a prova
            que acompanha o repasse.
          </p>
        </>
      ) : (
        <EmptyState
          icon={<HandCoins />}
          title={`Nenhuma comissão em ${formatPeriod(period).toLowerCase()}`}
          description="Nenhum pedido deste mês usou um cupom com comissão configurada. Escolha outro mês ou vincule um parceiro a um cupom."
          action={
            <Button asChild variant="outline">
              <Link href="/partners/coupons">Ver cupons</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
