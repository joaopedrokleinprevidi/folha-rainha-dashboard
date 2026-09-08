import Link from 'next/link';
import { FilterX, TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import type { CostCoverage } from '@/types/api';

/**
 * The two things this screen must admit out loud.
 *
 * A profit number the owner cannot trust is worse than no number at all, so
 * both notices say plainly what is wrong and where to go and fix it.
 */

interface CostCoverageBannerProps {
  coverage: CostCoverage;
  /** Orders in the period with at least one item whose cost is unknown. */
  ordersMissingCost: number;
  ordersConsidered: number;
  /** Variants with no cost at all — the size of the work list. */
  variantsMissingCost: number;
}

export function CostCoverageBanner({
  coverage,
  ordersMissingCost,
  ordersConsidered,
  variantsMissingCost,
}: CostCoverageBannerProps) {
  if (coverage === 'COMPLETE') return null;

  const everything = coverage === 'MISSING';
  const orders = `${formatNumber(ordersMissingCost)} ${
    ordersMissingCost === 1 ? 'pedido' : 'pedidos'
  }`;

  return (
    <div className="mb-6 flex flex-col gap-4 rounded-xl border border-warning/40 bg-warning/12 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 gap-3">
        <span
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/25 text-warning-foreground dark:text-warning [&_svg]:size-4"
          aria-hidden
        >
          <TriangleAlert />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="font-display text-sm text-foreground">
            {everything
              ? 'Nenhum item vendido no período tem custo cadastrado.'
              : `${orders} de ${formatNumber(ordersConsidered)} têm itens sem custo cadastrado.`}
          </p>
          <p className="text-sm text-muted-foreground">
            Sem o custo, o CMV desses pedidos entra como zero — ou seja, o lucro e a margem
            mostrados aqui estão{' '}
            <strong className="font-medium text-foreground">superestimados</strong>.
            {variantsMissingCost > 0
              ? ` Faltam custos em ${formatNumber(variantsMissingCost)} ${
                  variantsMissingCost === 1 ? 'variação' : 'variações'
                }.`
              : null}
          </p>
        </div>
      </div>
      <Button asChild variant="outline" className="shrink-0 sm:w-auto">
        <Link href="/pricing/costs">Cadastrar custos</Link>
      </Button>
    </div>
  );
}

/**
 * Filters that live in the URL and travel to the API, but that the endpoint
 * does not narrow by yet. Saying so beats a screen that silently answers a
 * different question from the one the owner asked.
 */
export function UnappliedFiltersNote({ filters }: { filters: string[] }) {
  if (filters.length === 0) return null;

  const list =
    filters.length === 1
      ? filters[0]
      : `${filters.slice(0, -1).join(', ')} e ${filters[filters.length - 1]}`;

  return (
    <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
      <FilterX className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        Os filtros de {list} ficam salvos no endereço e já são enviados à API, mas
        /api/pricing ainda não recorta os números por eles — o que está abaixo considera
        todos os pedidos do período.
      </span>
    </p>
  );
}
