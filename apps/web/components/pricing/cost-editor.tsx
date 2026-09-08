'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  PackageSearch,
  Save,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { saveCosts } from '@/app/(dashboard)/pricing/costs/actions';
import { formatPercentValue } from '@/components/pricing/pricing-options';
import { EmptyState } from '@/components/shared/empty-state';
import { Money } from '@/components/shared/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CostsResponse } from '@/types/api';

/**
 * Bulk cost entry, built for one sitting of three hundred numbers.
 *
 * Everything the screen can do lives in this one client component — search,
 * the "só o que falta" filter, paging, the target-margin helper and the save —
 * because all of them are ways of LEAVING the current set of typed values, and
 * a guard split across four components is a guard that eventually lets an hour
 * of typing disappear. Nothing navigates without asking first.
 *
 * Edits are held in a draft map keyed by variant id and sent in a single PATCH,
 * which is also how the API wants them: one request, up to `MAX_COST_UPDATES`
 * rows, one transaction.
 */

interface CostEditorProps {
  data: CostsResponse;
  search: string;
  /** True while the list is narrowed to the variants that still lack a cost. */
  missing: boolean;
}

interface Change {
  variantId: string;
  costPrice: number | null;
}

export function CostEditor({ data, search, missing }: CostEditorProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [saving, startSaving] = React.useTransition();

  const rows = data.items;

  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [term, setTerm] = React.useState(search);
  const [targetMargin, setTargetMargin] = React.useState('');

  // The URL can change from the outside (back/forward, a cleared filter)
  // without going through the handlers below, so the box is realigned during
  // render rather than in an effect that would cost a second pass.
  const [appliedSearch, setAppliedSearch] = React.useState(search);
  if (appliedSearch !== search) {
    setAppliedSearch(search);
    setTerm(search);
  }

  const { changes, invalid } = React.useMemo(() => {
    const list: Change[] = [];
    let broken = 0;

    for (const row of rows) {
      const raw = draft[row.variantId];
      if (raw === undefined) continue;

      const parsed = parseCost(raw);
      if (!parsed.ok) {
        broken += 1;
        continue;
      }
      // Typing a value back to what it already was is not a change.
      if (parsed.value === row.costPrice) continue;

      list.push({ variantId: row.variantId, costPrice: parsed.value });
    }

    return { changes: list, invalid: broken };
  }, [draft, rows]);

  const pending = changes.length + invalid;

  // The browser's own guard, for the reload / close / back-out-of-the-app case
  // that no in-app handler ever sees.
  React.useEffect(() => {
    if (pending === 0) return;

    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }

    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  /** Every route change goes through here, so nothing is ever lost silently. */
  function confirmLeaving(): boolean {
    if (pending === 0) return true;

    const ok = window.confirm(
      `Você tem ${pending} ${
        pending === 1 ? 'alteração não salva' : 'alterações não salvas'
      }. Sair desta lista vai descartar ${pending === 1 ? 'ela' : 'elas'}. Continuar?`,
    );
    if (ok) setDraft({});
    return ok;
  }

  function navigate(patch: Record<string, string | null>) {
    if (!confirmLeaving()) return;

    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function applySearch(value: string) {
    navigate({ search: value.trim() || null, page: null });
  }

  function fillFromTargetMargin() {
    const margin = parseNumber(targetMargin);
    if (margin === null || margin < 0 || margin > 99) {
      toast.error('Informe uma margem alvo entre 0 e 99%.');
      return;
    }

    const next = { ...draft };
    let filled = 0;

    for (const row of rows) {
      const current = next[row.variantId] ?? toInput(row.costPrice);
      // Only the blanks: silently rewriting a cost the operator already
      // confirmed would be the one unrecoverable thing this screen could do.
      if (current.trim() !== '') continue;
      if (row.price <= 0) continue;

      // margem = (preço − custo) / preço, resolvida para o custo. É a mesma
      // conta do `unitMarginPercent` do servidor, ao contrário: o valor
      // definitivo continua vindo de lá depois de salvar.
      next[row.variantId] = toInput(round2(row.price * (1 - margin / 100)));
      filled += 1;
    }

    if (filled === 0) {
      toast.info('Nenhuma linha vazia nesta página para preencher.');
      return;
    }

    setDraft(next);
    toast.success(
      `${filled} ${filled === 1 ? 'custo preenchido' : 'custos preenchidos'} com margem de ${margin}%. Confira e salve.`,
    );
  }

  function handleSave() {
    if (changes.length === 0 || invalid > 0) return;

    startSaving(async () => {
      const result = await saveCosts(
        changes.map((change) => ({
          variantId: change.variantId,
          costPrice: change.costPrice,
        })),
      );

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      setDraft({});
      toast.success(
        `${result.updated} ${
          result.updated === 1 ? 'custo salvo' : 'custos salvos'
        }. O lucro já considera ${result.updated === 1 ? 'ele' : 'eles'}.`,
      );
    });
  }

  const from = (data.page - 1) * data.perPage + 1;
  const to = Math.min(data.page * data.perPage, data.total);

  return (
    <>
      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex flex-col gap-3 border-b px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                applySearch(term);
              }}
              className="relative w-full sm:max-w-xs"
            >
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Buscar por produto ou SKU"
                aria-label="Buscar por produto ou SKU"
                className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
              />
              {term ? (
                <button
                  type="button"
                  onClick={() => {
                    setTerm('');
                    applySearch('');
                  }}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  aria-label="Limpar busca"
                >
                  <X className="size-4" />
                </button>
              ) : null}
              <button type="submit" className="sr-only">
                Buscar
              </button>
            </form>

            <Button
              variant={missing ? 'default' : 'outline'}
              size="sm"
              aria-pressed={missing}
              onClick={() => navigate({ missing: missing ? 'false' : null, page: null })}
              className="w-full sm:w-auto"
            >
              Somente sem custo
            </Button>
          </div>

          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <label
                htmlFor="target-margin"
                className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
              >
                Margem alvo
                <Tooltip>
                  <TooltipTrigger type="button" className="underline decoration-dotted">
                    ?
                  </TooltipTrigger>
                  <TooltipContent>
                    Preenche o custo das linhas ainda vazias desta página a partir do preço.
                    Linhas que já têm custo não são tocadas.
                  </TooltipContent>
                </Tooltip>
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="target-margin"
                  inputMode="decimal"
                  value={targetMargin}
                  onChange={(event) => setTargetMargin(event.target.value)}
                  placeholder="60"
                  className="tabular h-8 w-20 text-right"
                />
                <span className="text-sm text-muted-foreground">%</span>
                <Button variant="outline" size="sm" onClick={fillFromTargetMargin}>
                  Preencher vazios
                </Button>
              </div>
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            className="border-0"
            icon={<PackageSearch />}
            title={
              missing || search
                ? 'Nenhuma variação encontrada'
                : 'Nenhuma variação cadastrada'
            }
            description={
              missing && !search
                ? 'Todas as variações da loja já têm custo cadastrado. É disso que o lucro precisava.'
                : search
                  ? 'Nenhuma variação corresponde à busca com os filtros atuais.'
                  : 'Assim que a sincronização trouxer os produtos, eles aparecem aqui.'
            }
            action={
              missing || search ? (
                <Button
                  variant="outline"
                  onClick={() => navigate({ search: null, missing: 'false', page: null })}
                >
                  Ver todas as variações
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Produto</TableHead>
                <TableHead>Variação</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead className="text-right">Preço</TableHead>
                <TableHead className="text-right">Custo</TableHead>
                <TableHead className="text-right">Margem</TableHead>
                <TableHead className="text-right">Vendidas 90d</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const raw = draft[row.variantId];
                const touched = raw !== undefined;
                const value = touched ? raw : toInput(row.costPrice);
                const parsed = parseCost(value);
                const broken = !parsed.ok;

                // While the row is untouched the server's own margin is shown,
                // so the resting state of the screen is always the API's
                // arithmetic; only the live preview is computed here.
                const margin = touched
                  ? parsed.ok
                    ? unitMargin(row.price, parsed.value)
                    : null
                  : row.marginPercent;

                return (
                  <TableRow key={row.variantId}>
                    <TableCell className="max-w-[18rem]">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {row.productName}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {row.variantName ?? '—'}
                    </TableCell>
                    <TableCell className="tabular text-xs text-muted-foreground">
                      {row.sku ?? '—'}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      <Money value={row.price} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        inputMode="decimal"
                        value={value}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            [row.variantId]: event.target.value,
                          }))
                        }
                        onKeyDown={(event) => {
                          if (event.key !== 'Escape') return;
                          setDraft((current) => {
                            const next = { ...current };
                            delete next[row.variantId];
                            return next;
                          });
                        }}
                        placeholder="—"
                        aria-invalid={broken}
                        aria-label={`Custo de ${describeRow(row.productName, row.variantName)}`}
                        className={cn(
                          'tabular ml-auto h-8 w-24 text-right',
                          touched && !broken && 'border-primary/50',
                        )}
                      />
                    </TableCell>
                    <TableCell
                      className={cn(
                        'tabular text-right text-sm',
                        margin !== null && margin < 0 && 'text-destructive',
                      )}
                    >
                      {broken ? (
                        <span className="text-destructive">valor inválido</span>
                      ) : margin === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        formatPercentValue(margin)
                      )}
                    </TableCell>
                    <TableCell className="tabular text-right text-sm text-muted-foreground">
                      {formatNumber(row.unitsSold90d)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {data.total > 0 ? (
          <div className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="tabular text-xs text-muted-foreground">
              Mostrando {formatNumber(from)}–{formatNumber(to)} de {formatNumber(data.total)}
            </p>
            <div className="flex items-center gap-2">
              <span className="tabular text-xs text-muted-foreground">
                Página {formatNumber(data.page)} de{' '}
                {formatNumber(Math.max(data.totalPages, 1))}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={data.page <= 1}
                onClick={() =>
                  navigate({ page: data.page - 1 <= 1 ? null : String(data.page - 1) })
                }
                aria-label="Página anterior"
              >
                <ChevronLeft />
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => navigate({ page: String(data.page + 1) })}
                aria-label="Próxima página"
              >
                Próxima
                <ChevronRight />
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Room for the floating bar, so it never covers the last row. */}
      {pending > 0 ? <div className="h-24" aria-hidden /> : null}

      {pending > 0 ? (
        <div className="fixed inset-x-4 bottom-4 z-30 mx-auto flex max-w-2xl flex-col gap-3 rounded-xl border bg-card p-3 shadow-lg sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-foreground">
            <span className="font-medium">
              {formatNumber(pending)}{' '}
              {pending === 1 ? 'alteração não salva' : 'alterações não salvas'}
            </span>
            {invalid > 0 ? (
              <span className="block text-xs text-destructive">
                {formatNumber(invalid)}{' '}
                {invalid === 1 ? 'valor inválido' : 'valores inválidos'} — corrija para salvar.
              </span>
            ) : null}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDraft({})} disabled={saving}>
              <Undo2 aria-hidden />
              Descartar
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || invalid > 0 || changes.length === 0}
            >
              {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
              Salvar alterações ({formatNumber(changes.length)})
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}

// --- Pure helpers ----------------------------------------------------------

function describeRow(productName: string, variantName: string | null): string {
  return variantName ? `${productName} — ${variantName}` : productName;
}

/** Two decimals, the way the Decimal(12,2) column stores them. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** How a stored cost is shown in the input: pt-BR, with the decimal comma. */
function toInput(value: number | null): string {
  return value === null ? '' : value.toFixed(2).replace('.', ',');
}

/**
 * Accepts what a Brazilian keyboard actually types: "19,90", "19.90" and
 * "1.234,56" all mean the same amount. A blank clears the cost.
 *
 * Same rules as the variant editor on the product page — that component owns
 * its copy and this one owns this, because neither exports it and the two
 * screens must never disagree about what "19,90" means.
 */
function parseCost(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };

  const value = parseNumber(trimmed);
  if (value === null || value < 0) return { ok: false };
  return { ok: true, value: round2(value) };
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  // A comma present means pt-BR notation, so the dots are thousand separators.
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;

  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/**
 * The live preview while a cost is being typed.
 *
 * The authority is `computeProfit` on the server — this is the same arithmetic
 * for one unit with no order around it, and the value the screen keeps after a
 * save is always the one the API sends back.
 */
function unitMargin(price: number, cost: number | null): number | null {
  if (cost === null || price <= 0) return null;
  return round2(((price - cost) / price) * 100);
}
