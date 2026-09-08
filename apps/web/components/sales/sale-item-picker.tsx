'use client';

import * as React from 'react';
import { Check, Loader2, PackageSearch, Search } from 'lucide-react';

import { searchVariants } from '@/app/(dashboard)/sales/new/actions';
import { ProductThumbnail } from '@/components/products/product-thumbnail';
import { StockLevelBadge } from '@/components/shared/status-badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InventoryRow } from '@/types/api';

interface SaleItemPickerProps {
  onPick: (row: InventoryRow) => void;
  /** Variations already on the sale — picking one again bumps its quantity. */
  addedVariantIds: ReadonlySet<string>;
  disabled?: boolean;
}

const DEBOUNCE_MS = 300;
const MIN_QUERY = 2;

/**
 * Search the catalog and drop a variation onto the sale.
 *
 * The stock of each result is shown right in the list, before the operator has
 * committed to anything: a sale that asks for more than the shelf has is
 * refused whole by the API, and finding that out at submit time — after typing
 * eight lines — is the frustrating version of this screen.
 */
export function SaleItemPicker({ onPick, addedVariantIds, disabled }: SaleItemPickerProps) {
  const [query, setQuery] = React.useState('');
  /**
   * Rows are stored together with the query that produced them, so "which
   * results are these?" is never a guess. Everything else the list needs —
   * whether a search is in flight, whether it came back empty — is derived
   * from comparing the two, which is also what keeps the effect below free of
   * the cascading setState the reset branch would otherwise need.
   */
  const [found, setFound] = React.useState<{ query: string; rows: InventoryRow[] }>({
    query: '',
    rows: [],
  });

  const trimmed = query.trim();
  const wanted = trimmed.length >= MIN_QUERY;
  const settled = found.query === trimmed;
  const results = settled ? found.rows : [];
  const searching = wanted && !settled;

  React.useEffect(() => {
    if (!wanted || settled) return;

    // `live` keeps a slow answer from overwriting a newer one: the effect is
    // torn down on every keystroke, so only the last request still running is
    // allowed to write into state.
    let live = true;

    const timeout = setTimeout(async () => {
      const rows = await searchVariants(trimmed);
      if (live) setFound({ query: trimmed, rows });
    }, DEBOUNCE_MS);

    return () => {
      live = false;
      clearTimeout(timeout);
    };
  }, [wanted, settled, trimmed]);

  return (
    <div className="space-y-2">
      <Label htmlFor="sale-item-search">Adicionar item</Label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id="sale-item-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar produto, variação ou SKU"
          autoComplete="off"
          disabled={disabled}
          className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
        />
        {searching ? (
          <Loader2
            className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
            aria-hidden
          />
        ) : null}
      </div>

      {trimmed.length >= MIN_QUERY ? (
        <div className="scrollbar-thin max-h-72 overflow-y-auto rounded-lg border bg-card">
          {results.length > 0 ? (
            <ul className="divide-y">
              {results.map((row) => {
                const added = addedVariantIds.has(row.variantId);

                return (
                  <li key={row.variantId}>
                    <button
                      type="button"
                      onClick={() => onPick(row)}
                      disabled={disabled}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                    >
                      <ProductThumbnail
                        src={row.imageUrl}
                        alt=""
                        className="size-9"
                        iconClassName="size-3.5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-foreground">
                          {row.productName}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {row.variantName ?? 'Variação única'}
                          {row.sku ? ` · ${row.sku}` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="tabular block text-sm text-foreground">
                          {formatCurrency(row.price)}
                        </span>
                        <span className="tabular block text-xs text-muted-foreground">
                          {row.stockManaged && row.stock !== null
                            ? `${formatNumber(row.stock)} em estoque`
                            : 'sem controle'}
                        </span>
                      </span>
                      <StockLevelBadge level={row.level} className="hidden shrink-0 sm:inline-flex" />
                      {added ? (
                        <Check className="size-4 shrink-0 text-success" aria-label="Já adicionado" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p
              className={cn(
                'flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground',
                searching && 'opacity-70',
              )}
            >
              <PackageSearch className="size-4 shrink-0" aria-hidden />
              {searching
                ? 'Procurando no catálogo…'
                : `Nenhuma variação encontrada para "${trimmed}".`}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Digite ao menos {MIN_QUERY} letras do nome do produto, da variação ou do SKU.
        </p>
      )}
    </div>
  );
}
