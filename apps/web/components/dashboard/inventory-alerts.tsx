import Link from 'next/link';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { StockLevelBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import type { InventoryRow, StockLevel } from '@/types/api';

interface InventoryAlertsProps {
  outOfStock: InventoryRow[];
  lowStock: InventoryRow[];
  outOfStockTotal: number;
  lowStockTotal: number;
  /** Below this many units a variant is flagged as low. */
  lowStockThreshold: number | null;
}

/**
 * What needs restocking, worst first: everything that is already out, then
 * everything about to be. Both lists are short on purpose — this is a nudge
 * toward /inventory, not a replacement for it.
 */
export function InventoryAlerts({
  outOfStock,
  lowStock,
  outOfStockTotal,
  lowStockTotal,
  lowStockThreshold,
}: InventoryAlertsProps) {
  const isCalm = outOfStock.length === 0 && lowStock.length === 0;

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Atenção no estoque</CardTitle>
        <CardDescription>
          {lowStockThreshold === null
            ? 'Variações esgotadas ou perto de acabar'
            : `Variações esgotadas ou com menos de ${formatNumber(lowStockThreshold)} unidades`}
        </CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/inventory">
              Ver estoque
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-3 pb-2">
        {isCalm ? (
          <EmptyState
            className="border-0 py-10"
            icon={<ShieldCheck aria-hidden />}
            title="Estoque tranquilo"
            description="Nenhuma variação esgotada ou com estoque baixo agora. Nada exige sua atenção."
          />
        ) : (
          <div className="space-y-5">
            <AlertSection
              level="OUT_OF_STOCK"
              rows={outOfStock}
              total={outOfStockTotal}
              emptyLabel="Nada esgotado no momento."
            />
            <AlertSection
              level="LOW_STOCK"
              rows={lowStock}
              total={lowStockTotal}
              emptyLabel="Nenhuma variação perto de acabar."
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AlertSection({
  level,
  rows,
  total,
  emptyLabel,
}: {
  level: StockLevel;
  rows: InventoryRow[];
  total: number;
  emptyLabel: string;
}) {
  return (
    <section>
      <div className="flex items-center justify-between gap-3 px-3">
        <StockLevelBadge level={level} />
        <span className="tabular text-xs text-muted-foreground">
          {formatNumber(total)} {total === 1 ? 'variação' : 'variações'}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="px-3 pt-2 text-xs text-muted-foreground">{emptyLabel}</p>
      ) : (
        <ul className="mt-1">
          {rows.map((row) => (
            <li key={row.variantId}>
              <Link
                href={`/products/${row.productId}`}
                className="flex items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-muted/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">
                    {row.productName}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[row.variantName, row.sku].filter(Boolean).join(' · ') || 'Variação única'}
                  </span>
                </span>
                <span className="tabular shrink-0 text-sm font-medium text-foreground">
                  {row.stock === null ? '—' : `${formatNumber(row.stock)} un.`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
