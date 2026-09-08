import type { Metadata } from 'next';
import Link from 'next/link';
import { PackageCheck, TriangleAlert } from 'lucide-react';

import {
  parseIsoDay,
  readParam,
  type SearchParams,
} from '@/components/operations/operations-options';
import { PickingControls } from '@/components/operations/picking-controls';
import { PickingLines } from '@/components/operations/picking-lines';
import { PickingOrders } from '@/components/operations/picking-orders';
import { PickingPrintStyles } from '@/components/operations/picking-print-styles';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { PickingListResponse } from '@/types/api';

export const metadata: Metadata = {
  title: 'Separação',
  description:
    'O lote do dia: o que separar da prateleira, agrupado por produto, e a quais pedidos cada unidade pertence.',
};

/**
 * Ranges are half-open — the end is midnight of the following day — so the
 * label has to step back a day to name the last day included.
 */
function inclusiveEnd(end: string): Date {
  return new Date(new Date(end).getTime() - 86_400_000);
}

function describeWindow(range: { start: string; end: string }): string {
  const start = formatDate(range.start);
  const end = formatDate(inclusiveEnd(range.end));
  return start === end ? start : `${start} a ${end}`;
}

export default async function PickingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  // Both bounds are optional: no params at all means today, which is what this
  // screen is opened for. The API applies that default in the store's timezone,
  // where it belongs.
  const from = parseIsoDay(readParam(params, 'from'));
  const to = parseIsoDay(readParam(params, 'to'));

  let data: PickingListResponse | null = null;
  let loadError: string | null = null;

  try {
    data = await apiFetch<PickingListResponse>(
      `/operations/picking-list${buildQuery({ from, to })}`,
    );
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível montar a lista de separação.';
  }

  return (
    <div data-picking-sheet>
      <PickingPrintStyles />

      <PageHeader
        title="Lista de separação"
        description={
          data
            ? `Pedidos pagos e ainda não enviados de ${describeWindow(data.range)}.`
            : 'Pedidos pagos e ainda não enviados.'
        }
      >
        <PickingControls from={from ?? ''} to={to ?? ''} />
      </PageHeader>

      {loadError ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível montar a lista"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/picking">Tentar novamente</Link>
            </Button>
          }
        />
      ) : !data ? null : data.orders.length === 0 ? (
        <EmptyState
          icon={<PackageCheck />}
          title="Nada para separar"
          description={`Nenhum pedido pago aguardando envio em ${describeWindow(data.range)}. Amplie o período para ver pedidos de dias anteriores.`}
          action={
            <Button variant="outline" asChild>
              <Link href="/orders">Ver todos os pedidos</Link>
            </Button>
          }
        />
      ) : (
        <div
          data-picking-grid
          className="grid items-start gap-6 *:min-w-0 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
        >
          <PickingLines
            lines={data.lines}
            totalUnits={data.totalUnits}
            batchKey={`${data.range.start}|${data.range.end}`}
          />
          <PickingOrders orders={data.orders} />
        </div>
      )}
    </div>
  );
}
