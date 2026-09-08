'use client';

import * as React from 'react';
import { Loader2, Search, UserPlus, UserRound, UserX, X } from 'lucide-react';

import { searchCustomers } from '@/app/(dashboard)/sales/new/actions';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCurrency, formatNumber, initials } from '@/lib/format';
import type { CustomerListItem } from '@/types/api';

/**
 * Who bought. The API takes a customer id OR a new customer OR neither, and
 * those three are genuinely different situations, so the form asks which one
 * instead of guessing.
 *
 * "Sem cliente" is not a shortcut for laziness: a counter sale really has no
 * buyer to record, and inventing "Cliente Instagram" as a person would quietly
 * poison every customer metric on the dashboard with a fake repeat buyer.
 */
export type CustomerSelection =
  | { mode: 'existing'; customer: CustomerListItem | null }
  | { mode: 'new'; name: string; email: string; phone: string }
  | { mode: 'none' };

interface CustomerPickerProps {
  onChange: (selection: CustomerSelection) => void;
  /** Set once the operator has tried to submit, so errors are not premature. */
  invalid?: boolean;
  disabled?: boolean;
}

type Mode = CustomerSelection['mode'];

const DEBOUNCE_MS = 300;
const MIN_QUERY = 2;

export function CustomerPicker({ onChange, invalid, disabled }: CustomerPickerProps) {
  const [mode, setMode] = React.useState<Mode>('existing');
  const [selected, setSelected] = React.useState<CustomerListItem | null>(null);
  const [draft, setDraft] = React.useState({ name: '', email: '', phone: '' });

  const [query, setQuery] = React.useState('');
  /** Rows kept beside the query that produced them — see the item picker. */
  const [found, setFound] = React.useState<{ query: string; rows: CustomerListItem[] }>({
    query: '',
    rows: [],
  });

  const trimmed = query.trim();
  const searchable = mode === 'existing' && !selected && trimmed.length >= MIN_QUERY;
  const settled = found.query === trimmed;
  const results = settled ? found.rows : [];
  const searching = searchable && !settled;

  React.useEffect(() => {
    if (!searchable || settled) return;

    // `live` keeps a slow answer from overwriting a newer one: the effect is
    // torn down on every keystroke, so only the last request still running is
    // allowed to write into state.
    let live = true;

    const timeout = setTimeout(async () => {
      const rows = await searchCustomers(trimmed);
      if (live) setFound({ query: trimmed, rows });
    }, DEBOUNCE_MS);

    return () => {
      live = false;
      clearTimeout(timeout);
    };
  }, [searchable, settled, trimmed]);

  /**
   * The three modes each keep their own draft, so switching tabs to check
   * something and coming back does not wipe what was already typed. Only the
   * active one is ever published upward.
   */
  function publish(
    nextMode: Mode,
    nextSelected: CustomerListItem | null,
    nextDraft: typeof draft,
  ): void {
    if (nextMode === 'existing') {
      onChange({ mode: 'existing', customer: nextSelected });
    } else if (nextMode === 'new') {
      onChange({ mode: 'new', ...nextDraft });
    } else {
      onChange({ mode: 'none' });
    }
  }

  function changeMode(value: string): void {
    const next: Mode = value === 'new' || value === 'none' ? value : 'existing';
    setMode(next);
    publish(next, selected, draft);
  }

  function pick(customer: CustomerListItem): void {
    setSelected(customer);
    setQuery('');
    publish('existing', customer, draft);
  }

  function clearSelection(): void {
    setSelected(null);
    publish('existing', null, draft);
  }

  function editDraft(patch: Partial<typeof draft>): void {
    const next = { ...draft, ...patch };
    setDraft(next);
    publish('new', selected, next);
  }

  return (
    <Tabs value={mode} onValueChange={changeMode} className="gap-3">
      <TabsList className="grid w-full grid-cols-3 *:min-w-0 sm:flex sm:w-auto">
        <TabsTrigger value="existing" disabled={disabled}>
          <UserRound className="hidden min-[400px]:block" aria-hidden />
          <span className="truncate">Já é cliente</span>
        </TabsTrigger>
        <TabsTrigger value="new" disabled={disabled}>
          <UserPlus className="hidden min-[400px]:block" aria-hidden />
          <span className="truncate">Novo cliente</span>
        </TabsTrigger>
        <TabsTrigger value="none" disabled={disabled}>
          <UserX className="hidden min-[400px]:block" aria-hidden />
          <span className="truncate">Sem cliente</span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="existing">
        {selected ? (
          <div className="flex items-center gap-3 rounded-lg border bg-secondary/40 px-3 py-2.5">
            <Avatar className="size-9">
              <AvatarFallback>{initials(selected.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{selected.name}</p>
              <p className="tabular truncate text-xs text-muted-foreground">
                {selected.email ?? selected.phone ?? 'Sem contato cadastrado'} ·{' '}
                {formatNumber(selected.ordersCount)}{' '}
                {selected.ordersCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
                {formatCurrency(selected.totalSpent)}
              </p>
            </div>
            <button
              type="button"
              onClick={clearSelection}
              disabled={disabled}
              className="shrink-0 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-label="Escolher outro cliente"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por nome, e-mail ou telefone"
                aria-label="Buscar cliente cadastrado"
                autoComplete="off"
                disabled={disabled}
                aria-invalid={invalid}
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
              <div className="scrollbar-thin max-h-56 overflow-y-auto rounded-lg border bg-card">
                {results.length > 0 ? (
                  <ul className="divide-y">
                    {results.map((customer) => (
                      <li key={customer.id}>
                        <button
                          type="button"
                          onClick={() => pick(customer)}
                          disabled={disabled}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
                        >
                          <Avatar className="size-8">
                            <AvatarFallback>{initials(customer.name)}</AvatarFallback>
                          </Avatar>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-foreground">
                              {customer.name}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {customer.email ?? customer.phone ?? 'Sem contato cadastrado'}
                            </span>
                          </span>
                          <span className="tabular shrink-0 text-xs text-muted-foreground">
                            {formatNumber(customer.ordersCount)}{' '}
                            {customer.ordersCount === 1 ? 'pedido' : 'pedidos'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-3 py-4 text-sm text-muted-foreground">
                    {searching
                      ? 'Procurando…'
                      : `Ninguém encontrado para "${trimmed}". Cadastre em "Novo cliente".`}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Digite ao menos {MIN_QUERY} letras para procurar quem já comprou na loja.
              </p>
            )}
          </div>
        )}
      </TabsContent>

      <TabsContent value="new">
        <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="sale-customer-name">Nome</Label>
            <Input
              id="sale-customer-name"
              value={draft.name}
              onChange={(event) => editDraft({ name: event.target.value })}
              placeholder="Como o cliente se identifica"
              maxLength={160}
              autoComplete="off"
              disabled={disabled}
              aria-invalid={invalid && draft.name.trim() === ''}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sale-customer-email">E-mail</Label>
            <Input
              id="sale-customer-email"
              type="email"
              value={draft.email}
              onChange={(event) => editDraft({ email: event.target.value })}
              placeholder="opcional"
              maxLength={180}
              autoComplete="off"
              disabled={disabled}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sale-customer-phone">Telefone</Label>
            <Input
              id="sale-customer-phone"
              type="tel"
              value={draft.phone}
              onChange={(event) => editDraft({ phone: event.target.value })}
              placeholder="opcional"
              maxLength={40}
              autoComplete="off"
              disabled={disabled}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Se o e-mail ou o telefone já existirem na loja, a venda é ligada a esse cadastro em vez
            de criar um cliente repetido.
          </p>
        </div>
      </TabsContent>

      <TabsContent value="none">
        <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
          Venda de balcão: nenhum cliente é criado. O faturamento e o estoque entram normalmente,
          mas a venda não aparece no histórico de ninguém.
        </p>
      </TabsContent>
    </Tabs>
  );
}
