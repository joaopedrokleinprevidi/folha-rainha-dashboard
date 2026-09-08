import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  CalendarRange,
  HandCoins,
  Receipt,
  ShoppingBag,
  StickyNote,
  TriangleAlert,
  Wallet,
  X,
} from 'lucide-react';

import { formatPeriod } from '@/components/partners/commission-labels';
import { CommissionsLedger, CommissionsSummary } from '@/components/partners/commissions-ledger';
import { PartnerCouponsCard } from '@/components/partners/partner-coupons-card';
import { PartnerPeriodsTable } from '@/components/partners/partner-periods-table';
import { PartnerProfileHeader } from '@/components/partners/partner-profile-header';
import { TablePagination, TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { MetricCard } from '@/components/shared/metric-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, apiFetchOrNull, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { CommissionsResponse, PartnerDetail } from '@/types/api';

/** The ledger is proof, not a feed — a generous page keeps a month on one screen. */
const LEDGER_PAGE_SIZE = 50;

/** The payout bucket the API stores: "AAAA-MM". */
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

type SearchParams = Record<string, string | string[] | undefined>;

interface PartnerPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}

function readParam(params: SearchParams, key: string): string | undefined {
  const raw = params[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readPage(params: SearchParams): number {
  const parsed = Number(readParam(params, 'page') ?? '1');
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

function getPartner(id: string): Promise<PartnerDetail | null> {
  return apiFetchOrNull<PartnerDetail>(`/partners/${encodeURIComponent(id)}`);
}

export async function generateMetadata({ params }: PartnerPageProps): Promise<Metadata> {
  const { id } = await params;
  const partner = await getPartner(id);
  return { title: partner ? partner.name : 'Parceiro não encontrado' };
}

export default async function PartnerDetailPage({ params, searchParams }: PartnerPageProps) {
  const { id } = await params;
  const query = await searchParams;

  const partner = await getPartner(id);
  if (!partner) notFound();

  const rawPeriod = readParam(query, 'period');
  const period = rawPeriod && PERIOD_PATTERN.test(rawPeriod) ? rawPeriod : undefined;
  const page = readPage(query);

  let ledger: CommissionsResponse | null = null;
  let ledgerError: string | null = null;

  try {
    ledger = await apiFetch<CommissionsResponse>(
      `/commissions${buildQuery({ partnerId: partner.id, period, page, perPage: LEDGER_PAGE_SIZE })}`,
    );
  } catch (error) {
    // A redirect to /login is not an ApiRequestError — let it through.
    if (!(error instanceof ApiRequestError)) throw error;
    ledgerError = error.body?.message ?? 'Não foi possível carregar o extrato de comissões.';
  }

  // "Pendente" já inclui as aprovadas: é tudo o que a loja deve e ainda não pagou.
  const owed = partner.commissionPending;
  const accrued = partner.commissionPending + partner.commissionPaid;

  return (
    <div>
      <Link
        href="/partners"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Parceiros
      </Link>

      {/* No tab strip here: this is a page below "Parceiros", not a fourth tab,
          and the back link above already leads out of it. */}
      <PartnerProfileHeader partner={partner} />

      <div className="grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Receita gerada"
          value={formatCurrency(partner.revenueGenerated)}
          icon={<Wallet />}
          hint="Total dos pedidos válidos que usaram um cupom deste parceiro. Um pedido com dois cupons dele conta uma vez só."
        />
        <MetricCard
          label="Pedidos"
          value={formatNumber(partner.ordersCount)}
          icon={<ShoppingBag />}
          hint="Pedidos pagos e não cancelados em que um cupom deste parceiro foi usado."
        />
        <MetricCard
          label="Comissão total"
          value={formatCurrency(accrued)}
          icon={<Receipt />}
          hint="Tudo o que este parceiro já gerou de comissão: o que está em aberto mais o que já foi pago. Lançamentos cancelados ficam de fora."
        />
        <MetricCard
          label="A pagar"
          value={formatCurrency(owed)}
          icon={<HandCoins />}
          hint="Comissões pendentes e aprovadas — o que a loja ainda deve a este parceiro."
          footnote={owed > 0 ? undefined : 'Nada em aberto'}
        />
      </div>

      {partner.notes ? (
        <div className="mt-6 flex items-start gap-3 rounded-lg border border-dashed bg-muted/40 px-4 py-3">
          <StickyNote className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-sm whitespace-pre-line text-muted-foreground">{partner.notes}</p>
        </div>
      ) : null}

      <section className="mt-8">
        <PartnerCouponsCard coupons={partner.coupons} partnerId={partner.id} />
      </section>

      <section className="mt-8">
        <h2 className="mb-1.5 font-display text-lg text-foreground">Comissões por mês</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Cada mês é fechado separadamente. Marcar um mês como pago registra todas as comissões
          pendentes e aprovadas dele de uma vez.
        </p>

        {partner.periods.length > 0 ? (
          <TableShell>
            <PartnerPeriodsTable
              partnerId={partner.id}
              partnerName={partner.name}
              periods={partner.periods}
              selectedPeriod={period}
            />
          </TableShell>
        ) : (
          <EmptyState
            icon={<CalendarRange />}
            title="Nenhuma comissão ainda"
            description="Assim que um pedido usar um cupom deste parceiro, o mês aparece aqui."
          />
        )}
      </section>

      <section className="mt-8 scroll-mt-8" id="extrato">
        <h2 className="mb-1.5 font-display text-lg text-foreground">Extrato de comissões</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          A prova do que é devido: cada linha é uma venda, com a base de cálculo e a taxa que
          geraram o valor.
        </p>

        <TableShell>
          <TableToolbar>
            {ledger ? (
              <CommissionsSummary summary={ledger.summary} />
            ) : (
              <span className="text-xs text-muted-foreground">—</span>
            )}
            {period ? (
              <Badge variant="outline" asChild>
                <Link
                  href={`/partners/${partner.id}#extrato`}
                  className="gap-1.5 hover:text-foreground"
                >
                  {formatPeriod(period)}
                  <X aria-hidden />
                  <span className="sr-only">Remover filtro de mês</span>
                </Link>
              </Badge>
            ) : null}
          </TableToolbar>

          {ledgerError ? (
            <EmptyState
              className="border-0"
              icon={<TriangleAlert />}
              title="Não foi possível carregar o extrato"
              description={ledgerError}
              action={
                <Button asChild variant="outline">
                  <Link href={`/partners/${partner.id}`}>Tentar novamente</Link>
                </Button>
              }
            />
          ) : ledger && ledger.items.length > 0 ? (
            <>
              <CommissionsLedger entries={ledger.items} />
              <TablePagination
                page={ledger.page}
                totalPages={ledger.totalPages}
                total={ledger.total}
                perPage={ledger.perPage}
              />
            </>
          ) : period ? (
            <EmptyState
              className="border-0"
              icon={<Receipt />}
              title="Nenhuma comissão neste mês"
              description={`Não há lançamentos em ${formatPeriod(period).toLowerCase()}.`}
              action={
                <Button asChild variant="outline">
                  <Link href={`/partners/${partner.id}#extrato`}>Ver todos os meses</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              className="border-0"
              icon={<Receipt />}
              title="Nenhum lançamento ainda"
              description="As comissões aparecem aqui automaticamente quando um pedido usa um cupom deste parceiro com percentual definido."
            />
          )}
        </TableShell>
      </section>
    </div>
  );
}
