import type { Metadata } from 'next';
import Link from 'next/link';
import { ShoppingBag, TriangleAlert } from 'lucide-react';

import {
  DEFAULT_ORDER_SORT,
  isFulfillmentStatus,
  isIsoDay,
  isOrderSort,
  isOrderStatus,
  isPaymentStatus,
} from '@/components/orders/order-filter-options';
import { OrderFilters } from '@/components/orders/order-filters';
import { OrdersTable } from '@/components/orders/orders-table';
import { TablePagination, TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { OrderListItem, Paginated } from '@/types/api';

export const metadata: Metadata = {
  title: 'Pedidos',
  description: 'Todos os pedidos da loja, com busca, período e filtros de situação.',
};

type SearchParams = Record<string, string | string[] | undefined>;

/** First value of a repeated param, trimmed; blank counts as absent. */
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

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  // Unknown values are dropped rather than forwarded: the API validates with
  // zod and would answer 400, turning a mistyped URL into an error screen.
  // Order numbers are printed as "#1042", so that is what gets pasted into the
  // search box; the API only matches bare digits.
  const search = readParam(params, 'search')?.replace(/^#(?=\d)/, '');
  const statusParam = readParam(params, 'status');
  const paymentParam = readParam(params, 'paymentStatus');
  const fulfillmentParam = readParam(params, 'fulfillmentStatus');
  const fromParam = readParam(params, 'from');
  const toParam = readParam(params, 'to');
  const sortParam = readParam(params, 'sort');

  const status = isOrderStatus(statusParam) ? statusParam : undefined;
  const paymentStatus = isPaymentStatus(paymentParam) ? paymentParam : undefined;
  const fulfillmentStatus = isFulfillmentStatus(fulfillmentParam) ? fulfillmentParam : undefined;
  const from = isIsoDay(fromParam) ? fromParam : undefined;
  const to = isIsoDay(toParam) ? toParam : undefined;
  const sort = isOrderSort(sortParam) ? sortParam : DEFAULT_ORDER_SORT;

  const query = buildQuery({
    page: readPage(params),
    search,
    status,
    paymentStatus,
    fulfillmentStatus,
    from,
    to,
    sort,
  });

  let data: Paginated<OrderListItem> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await apiFetch<Paginated<OrderListItem>>(`/orders${query}`);
  } catch (error) {
    // Anything that is not an API error — a redirect to /login, above all —
    // has to keep bubbling.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar os pedidos.';
  }

  const filtered = Boolean(
    search || status || paymentStatus || fulfillmentStatus || from || to,
  );

  return (
    <div>
      <PageHeader
        title="Pedidos"
        description={
          data
            ? `${formatNumber(data.total)} ${data.total === 1 ? 'pedido' : 'pedidos'} na loja.`
            : 'Acompanhe pagamento, envio e situação de cada pedido.'
        }
      />

      <TableShell>
        <TableToolbar>
          <SearchInput placeholder="Buscar por nº, cliente ou e-mail" />
          <OrderFilters />
        </TableToolbar>

        {errorMessage ? (
          <EmptyState
            className="border-0"
            icon={<TriangleAlert />}
            title="Não foi possível carregar os pedidos"
            description={errorMessage}
            action={
              <Button asChild variant="outline">
                <Link href="/orders">Tentar novamente</Link>
              </Button>
            }
          />
        ) : data && data.items.length > 0 ? (
          <>
            <OrdersTable orders={data.items} />
            <TablePagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              perPage={data.perPage}
            />
          </>
        ) : filtered ? (
          <EmptyState
            className="border-0"
            icon={<ShoppingBag />}
            title="Nenhum pedido encontrado"
            description="Nenhum pedido corresponde à busca e aos filtros selecionados."
            action={
              <Button asChild variant="outline">
                <Link href="/orders">Limpar filtros</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="border-0"
            icon={<ShoppingBag />}
            title="Nenhum pedido ainda"
            description="Assim que a loja receber pedidos e a sincronização rodar, eles aparecem aqui."
          />
        )}
      </TableShell>
    </div>
  );
}
