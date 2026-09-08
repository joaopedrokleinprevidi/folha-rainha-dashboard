import type { Metadata } from 'next';
import Link from 'next/link';
import { Info, Plus, Receipt, SearchX, TriangleAlert } from 'lucide-react';

import { isIsoDay, isPaymentStatus } from '@/components/orders/order-filter-options';
import { isOrderChannel } from '@/components/sales/sale-options';
import { SalesFilters } from '@/components/sales/sales-filters';
import { SalesTable, type ManualSaleRow } from '@/components/sales/sales-table';
import { TablePagination, TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { OrderDetail, OrderListItem, Paginated } from '@/types/api';

export const metadata: Metadata = {
  title: 'Lançamentos',
  description:
    'Vendas feitas fora da loja online — Instagram, WhatsApp, presencial — registradas à mão.',
};

type SearchParams = Record<string, string | string[] | undefined>;

/** Rows shown at a time. Small on purpose — see `hydrate` below. */
const PAGE_SIZE = 20;
/** MAX_PAGE_SIZE on the API: the fewest round trips per order scanned. */
const SCAN_PAGE_SIZE = 100;
/** 1.000 of the most recent orders in the period. See `scanManualOrders`. */
const MAX_SCAN_PAGES = 10;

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

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  // Unknown values are dropped rather than forwarded: the API validates with
  // zod and would answer 422, turning a mistyped URL into an error screen.
  const search = readParam(params, 'search')?.replace(/^#(?=\d)/, '');
  const channelParam = readParam(params, 'channel');
  const paymentParam = readParam(params, 'paymentStatus');
  const fromParam = readParam(params, 'from');
  const toParam = readParam(params, 'to');

  const channel = isOrderChannel(channelParam) ? channelParam : undefined;
  const paymentStatus = isPaymentStatus(paymentParam) ? paymentParam : undefined;
  const from = isIsoDay(fromParam) ? fromParam : undefined;
  const to = isIsoDay(toParam) ? toParam : undefined;
  const page = readPage(params);

  const filtered = Boolean(search || channel || paymentStatus || from || to);

  let manual: OrderListItem[] = [];
  let truncated = false;
  let errorMessage: string | null = null;

  try {
    const scan = await scanManualOrders({
      perPage: SCAN_PAGE_SIZE,
      sort: 'placed_desc',
      search,
      paymentStatus,
      from,
      to,
    });
    truncated = scan.truncated;
    // The channel narrows the result here rather than in the query: no
    // storefront reports one, so `channel` is ours alone and /orders does not
    // filter on it.
    manual = channel ? scan.items.filter((order) => order.channel === channel) : scan.items;
  } catch (error) {
    // A redirect to /login is not an ApiRequestError — let it through.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar os lançamentos.';
  }

  const total = manual.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = manual.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const sales = await hydrate(visible);

  return (
    <div>
      <PageHeader
        title="Lançamentos"
        description={
          errorMessage
            ? 'Vendas feitas fora da loja online, registradas à mão.'
            : `${formatNumber(total)} ${total === 1 ? 'venda registrada' : 'vendas registradas'} à mão${filtered ? ' com os filtros atuais' : ''}.`
        }
      >
        <Button asChild>
          <Link href="/sales/new">
            <Plus />
            Novo lançamento
          </Link>
        </Button>
      </PageHeader>

      {truncated ? (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-dashed bg-muted/40 px-4 py-3">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">
            A lista percorre os{' '}
            {formatNumber(SCAN_PAGE_SIZE * MAX_SCAN_PAGES)} pedidos mais recentes do período. Para
            ver lançamentos mais antigos, escolha um período que os inclua.
          </p>
        </div>
      ) : null}

      <TableShell>
        <TableToolbar>
          <SearchInput placeholder="Buscar por nº, cliente ou e-mail" />
          <SalesFilters />
        </TableToolbar>

        {errorMessage ? (
          <EmptyState
            className="border-0"
            icon={<TriangleAlert />}
            title="Não foi possível carregar os lançamentos"
            description={errorMessage}
            action={
              <Button asChild variant="outline">
                <Link href="/sales">Tentar novamente</Link>
              </Button>
            }
          />
        ) : sales.length > 0 ? (
          <>
            <SalesTable sales={sales} />
            <TablePagination
              page={currentPage}
              totalPages={totalPages}
              total={total}
              perPage={PAGE_SIZE}
            />
          </>
        ) : filtered ? (
          <EmptyState
            className="border-0"
            icon={<SearchX />}
            title="Nenhum lançamento encontrado"
            description="Nenhuma venda registrada à mão corresponde à busca e aos filtros selecionados."
            action={
              <Button asChild variant="outline">
                <Link href="/sales">Limpar filtros</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="border-0"
            icon={<Receipt />}
            title="Nenhum lançamento ainda"
            description="Aqui ficam as vendas feitas fora da loja online — Instagram, WhatsApp, presencial. Registrar cada uma faz com que ela entre no faturamento, baixe o estoque e conte no lucro, como qualquer outro pedido."
            action={
              <Button asChild>
                <Link href="/sales/new">
                  <Plus />
                  Registrar a primeira venda
                </Link>
              </Button>
            }
          />
        )}
      </TableShell>
    </div>
  );
}

// --- Reading the manual sales ----------------------------------------------

interface ScanQuery {
  perPage: number;
  sort: string;
  search?: string;
  paymentStatus?: string;
  from?: string;
  to?: string;
}

/**
 * Collects the MANUAL orders out of /orders.
 *
 * There is no endpoint that lists lançamentos: a manual sale is an ordinary
 * order with `source = MANUAL`, and /orders does not filter on that column. So
 * the pages are read newest-first and sieved here. The search, the period and
 * the payment status ARE server-side filters, so they narrow what has to be
 * read in the first place.
 *
 * The scan is capped at MAX_SCAN_PAGES and says so on screen when it hits the
 * cap, instead of quietly showing a partial list. Adding `source` (and
 * `channel`) to `listOrdersQuery` would turn this whole function into one
 * request — worth doing the moment the store outgrows the cap.
 */
async function scanManualOrders(
  query: ScanQuery,
): Promise<{ items: OrderListItem[]; truncated: boolean }> {
  const first = await apiFetch<Paginated<OrderListItem>>(
    `/orders${buildQuery({ ...query, page: 1 })}`,
  );

  const pagesToScan = Math.min(first.totalPages, MAX_SCAN_PAGES);
  const rest =
    pagesToScan > 1
      ? await Promise.all(
          Array.from({ length: pagesToScan - 1 }, (_, index) =>
            apiFetch<Paginated<OrderListItem>>(
              `/orders${buildQuery({ ...query, page: index + 2 })}`,
            ),
          ),
        )
      : [];

  const items = [first, ...rest]
    .flatMap((response) => response.items)
    .filter((order) => order.source === 'MANUAL');

  return { items, truncated: first.totalPages > MAX_SCAN_PAGES };
}

/**
 * Fills in what the list endpoint does not carry.
 *
 * `isOnDemand`, `paymentMethodKind`, `cardBrand` and `installments` live on
 * `OrderDetail` only, and both are things this screen exists to show: whether a
 * piece was made to order, and how it was actually paid. One request per
 * visible row is the price of that, which is why the page shows 20 and not 50.
 * Promoting those four fields onto `OrderListItem` would remove the fan-out
 * entirely.
 *
 * A row whose detail fails to load still renders — with the safest reading of
 * each field — rather than taking the page down with it.
 */
async function hydrate(orders: OrderListItem[]): Promise<ManualSaleRow[]> {
  return Promise.all(
    orders.map(async (order) => {
      const detail = await detailOrNull(order.id);
      return {
        ...order,
        isOnDemand: detail?.isOnDemand ?? false,
        paymentMethodKind: detail?.paymentMethodKind ?? null,
        cardBrand: detail?.cardBrand ?? null,
        installments: detail?.installments ?? null,
      };
    }),
  );
}

async function detailOrNull(orderId: string): Promise<OrderDetail | null> {
  try {
    return await apiFetch<OrderDetail>(`/orders/${encodeURIComponent(orderId)}`);
  } catch (error) {
    // Again: a redirect out of an expired session must not be swallowed.
    if (!(error instanceof ApiRequestError)) throw error;
    return null;
  }
}
