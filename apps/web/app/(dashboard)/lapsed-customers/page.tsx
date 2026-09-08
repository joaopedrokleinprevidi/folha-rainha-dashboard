import type { Metadata } from 'next';
import Link from 'next/link';
import { MessageCircle, TriangleAlert, UserMinus, Users, Wallet } from 'lucide-react';

import { LapsedControls } from '@/components/operations/lapsed-controls';
import { LapsedCustomersTable } from '@/components/operations/lapsed-customers-table';
import {
  DEFAULT_LAPSED_MIN_ORDERS,
  DEFAULT_LAPSED_THRESHOLD,
  LAPSED_MIN_ORDERS_OPTIONS,
  LAPSED_THRESHOLD_OPTIONS,
  dayLabel,
  parseChoice,
  readPage,
  readParam,
  whatsappNumber,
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
import { ApiRequestError, apiFetch, apiFetchOrNull, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { LapsedCustomersResponse, StoreSummary } from '@/types/api';

export const metadata: Metadata = {
  title: 'Clientes que sumiram',
  description:
    'Quem já comprou mais de uma vez e parou. Uma lista para chamar no WhatsApp, não para admirar.',
};

export default async function LapsedCustomersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const page = readPage(params);
  const thresholdDays = parseChoice(
    readParam(params, 'thresholdDays'),
    LAPSED_THRESHOLD_OPTIONS,
    DEFAULT_LAPSED_THRESHOLD,
  );
  const minOrders = parseChoice(
    readParam(params, 'minOrders'),
    LAPSED_MIN_ORDERS_OPTIONS,
    DEFAULT_LAPSED_MIN_ORDERS,
  );

  let data: LapsedCustomersResponse | null = null;
  let loadError: string | null = null;

  try {
    data = await apiFetch<LapsedCustomersResponse>(
      `/operations/lapsed-customers${buildQuery({ page, thresholdDays, minOrders })}`,
    );
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível carregar os clientes.';
  }

  // The store's name goes into the pre-filled message, so it introduces itself
  // instead of arriving as an anonymous "oi".
  const store = await apiFetchOrNull<StoreSummary>('/stores/current');
  const storeName = store?.name ?? 'Folha Rainha';

  const reachable = data?.items.filter((row) => whatsappNumber(row.phone) !== null).length ?? 0;
  const pageValue = data?.items.reduce((sum, row) => sum + row.totalSpent, 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Clientes que sumiram"
        description={`Quem fez ${minOrders === 1 ? 'ao menos 1 pedido' : `ao menos ${minOrders} pedidos`} e não compra há ${dayLabel(
          thresholdDays,
        )}. Ordenado por quanto já gastou — comece pelo topo.`}
      >
        <LapsedControls thresholdDays={thresholdDays} minOrders={minOrders} />
      </PageHeader>

      {loadError ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar os clientes"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/lapsed-customers">Tentar novamente</Link>
            </Button>
          }
        />
      ) : !data ? null : (
        <>
          <div className="mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-3">
            <MetricCard
              label="Clientes sumidos"
              value={formatNumber(data.total)}
              icon={<UserMinus />}
              footnote={`sem comprar há ${dayLabel(thresholdDays)}`}
            />
            <MetricCard
              label="Já gastaram (nesta página)"
              value={formatCurrency(pageValue)}
              icon={<Wallet />}
              hint="Soma do total gasto pelos clientes listados nesta página — o que está em jogo se eles não voltarem."
              footnote={`${formatNumber(data.items.length)} de ${formatNumber(data.total)}`}
            />
            <MetricCard
              label="Dá para chamar"
              value={formatNumber(reachable)}
              icon={<MessageCircle />}
              hint="Clientes desta página com um telefone que dá para abrir no WhatsApp."
              footnote={
                reachable === data.items.length
                  ? 'todos com telefone válido'
                  : `${formatNumber(data.items.length - reachable)} sem telefone`
              }
            />
          </div>

          <TableShell>
            <TableToolbar>
              <p className="text-xs text-muted-foreground">
                A mensagem já vai escrita — é só revisar antes de enviar.
              </p>
              <Button variant="outline" size="sm" asChild>
                <Link href="/customers">
                  <Users />
                  Ver todos os clientes
                </Link>
              </Button>
            </TableToolbar>

            {data.items.length === 0 ? (
              <EmptyState
                className="border-0"
                icon={<Users />}
                title="Ninguém sumiu"
                description={`Nenhum cliente com ${minOrders === 1 ? '1 pedido ou mais' : `${minOrders} pedidos ou mais`} está há ${dayLabel(
                  thresholdDays,
                )} sem comprar. Aumente a janela ou reduza o histórico exigido para ampliar a busca.`}
                action={
                  <Button variant="outline" asChild>
                    <Link href="/customers">Ver todos os clientes</Link>
                  </Button>
                }
              />
            ) : (
              <>
                <LapsedCustomersTable rows={data.items} storeName={storeName} />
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
