import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { ManualSaleForm } from '@/components/sales/manual-sale-form';
import { PageHeader } from '@/components/shared/page-header';

export const metadata: Metadata = {
  title: 'Novo lançamento',
  description:
    'Registre uma venda feita fora da loja online para que ela entre no faturamento e baixe o estoque.',
};

/**
 * The page has no data to fetch, so Next would happily prerender it once — and
 * freeze the "agora" below at build time. The default date is the whole reason
 * this route is dynamic.
 */
export const dynamic = 'force-dynamic';

/**
 * The store's own clock, matching the period presets in
 * `@/components/orders/order-filter-options`. Resolving "hoje" against the
 * server's UTC would put an evening sale on the following day.
 */
const STORE_TIME_ZONE = 'America/Sao_Paulo';

const LOCAL_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: STORE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** `AAAA-MM-DDTHH:mm` — what `<input type="datetime-local">` expects. */
function storeNow(): string {
  const parts = new Map(
    LOCAL_PARTS.formatToParts(new Date()).map((part) => [part.type, part.value]),
  );
  const day = `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  // en-CA renders midnight as "24" in some runtimes; the input wants "00".
  const hour = parts.get('hour') === '24' ? '00' : parts.get('hour');
  return `${day}T${hour}:${parts.get('minute')}`;
}

export default function NewSalePage() {
  return (
    <div>
      <Link
        href="/sales"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Lançamentos
      </Link>

      <PageHeader
        title="Novo lançamento"
        description="Uma venda fechada no Instagram, no WhatsApp ou no balcão. Ao salvar, ela passa a valer como qualquer outro pedido: entra no faturamento, baixa o estoque e gera comissão se um cupom de parceiro for usado."
      />

      <ManualSaleForm defaultPlacedAt={storeNow()} />
    </div>
  );
}
