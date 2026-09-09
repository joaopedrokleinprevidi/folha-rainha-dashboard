'use client';

import * as React from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { createCostRule, removeCostRule } from '@/app/(dashboard)/pricing/cost-rules/actions';
import { ConditionBadges, ConditionPicker } from '@/components/pricing/rule-conditions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/format';
import type {
  CostRule,
  CostRuleBasis,
  CostRuleScope,
  CreateCostRuleInput,
  OrderChannel,
  PaymentMethodKind,
} from '@/types/api';

const SCOPE_LABELS: Record<CostRuleScope, string> = {
  STORE: 'Todos os produtos',
  CATEGORY: 'Uma categoria',
  PRODUCT: 'Um produto',
  VARIANT: 'Uma variação',
};

/**
 * Costs declared once instead of typed into three hundred variants.
 *
 * The one thing this screen has to teach, because getting it wrong is silent:
 * the NAME is the grouping key. Two rules called "Embalagem" are the same cost
 * declared at two levels and the narrowest wins; "Embalagem" and "Estampa" are
 * different costs and they add up.
 */
export function CostRulesPanel({
  rules,
  categories,
}: {
  rules: CostRule[];
  categories: string[];
}) {
  const grouped = React.useMemo(() => {
    const byLabel = new Map<string, CostRule[]>();
    for (const rule of rules) {
      byLabel.set(rule.label, [...(byLabel.get(rule.label) ?? []), rule]);
    }
    return [...byLabel.entries()];
  }, [rules]);

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <RuleDialog categories={categories} />
      </div>

      {rules.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nenhuma regra ainda. Uma regra diz um custo uma vez — &quot;embalagem das
          canecas custa R$ 3,50&quot; — e toda venda daquela categoria passa a carregar
          esse valor, sem você digitar variação por variação.
        </p>
      ) : (
        <div className="space-y-5">
          {grouped.map(([label, group]) => (
            <div key={label} className="rounded-lg border">
              <div className="flex items-baseline justify-between border-b px-4 py-2.5">
                <h3 className="font-medium">{label}</h3>
                {group.length > 1 ? (
                  <span className="text-xs text-muted-foreground">
                    {group.length} níveis — a mais específica vence
                  </span>
                ) : null}
              </div>
              <ul className="divide-y">
                {group.map((rule) => (
                  <RuleRow key={rule.id} rule={rule} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RuleRow({ rule }: { rule: CostRule }) {
  const [pending, startTransition] = React.useTransition();

  const target =
    rule.scope === 'CATEGORY'
      ? rule.categoryName
      : rule.scope === 'STORE'
        ? 'todos os produtos'
        : SCOPE_LABELS[rule.scope].toLowerCase();

  return (
    <li className="flex items-center gap-3 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate">{target}</p>
        {/* Uma regra condicional que aparece igual a uma incondicional é a
            mentira mais silenciosa desta tela: o operador acha que a taxa do Pix
            incide em toda venda. */}
        <ConditionBadges paymentMethods={rule.paymentMethods} channels={rule.channels} />
        {!rule.isActive ? (
          <p className="text-xs text-muted-foreground">inativa</p>
        ) : null}
      </div>
      <p className="tabular-nums">
        {rule.basis === 'PER_UNIT'
          ? `${formatCurrency(rule.value)} por unidade`
          : `${rule.value}% do preço`}
      </p>
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-label={`Excluir a regra ${rule.label}`}
        onClick={() =>
          startTransition(async () => {
            const result = await removeCostRule(rule.id);
            if (result.ok) toast.success('Regra removida.');
            else toast.error(result.message);
          })
        }
      >
        {pending ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <Trash2 className="size-4" aria-hidden />
        )}
      </Button>
    </li>
  );
}

function RuleDialog({ categories }: { categories: string[] }) {
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const [label, setLabel] = React.useState('');
  const [scope, setScope] = React.useState<CostRuleScope>('CATEGORY');
  const [categoryName, setCategoryName] = React.useState(categories[0] ?? '');
  const [basis, setBasis] = React.useState<CostRuleBasis>('PER_UNIT');
  const [value, setValue] = React.useState('');
  const [methods, setMethods] = React.useState<PaymentMethodKind[]>([]);
  const [channels, setChannels] = React.useState<OrderChannel[]>([]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const parsed = Number(value.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Informe um valor válido.');
      return;
    }
    if (!label.trim()) {
      setError('Dê um nome ao custo — é ele que decide o que soma e o que substitui.');
      return;
    }

    const input: CreateCostRuleInput = {
      label: label.trim(),
      scope,
      basis,
      value: parsed,
      paymentMethods: methods,
      channels,
      ...(scope === 'CATEGORY' ? { categoryName } : {}),
    };

    setError(null);
    startTransition(async () => {
      const result = await createCostRule(input);
      if (result.ok) {
        toast.success('Regra criada.');
        setLabel('');
        setValue('');
        setMethods([]);
        setChannels([]);
        setOpen(false);
      } else {
        setError(result.message);
        toast.error(result.message);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="size-4" aria-hidden />
          Nova regra
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nova regra de custo</DialogTitle>
          <DialogDescription>
            Um custo que toda venda daquilo carrega, sem precisar digitar variação por
            variação.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="rule-label">Nome do custo</Label>
            <Input
              id="rule-label"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Embalagem"
              maxLength={80}
              disabled={pending}
              autoComplete="off"
              aria-describedby="rule-label-hint"
            />
            <p id="rule-label-hint" className="text-xs text-muted-foreground">
              O nome decide o comportamento: custos com <strong>nomes diferentes</strong>{' '}
              somam. Duas regras com o <strong>mesmo nome</strong> são o mesmo custo dito
              em níveis diferentes, e a mais específica substitui a mais ampla.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="rule-scope">Onde se aplica</Label>
              <select
                id="rule-scope"
                value={scope}
                onChange={(event) => setScope(event.target.value as CostRuleScope)}
                disabled={pending}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
              >
                <option value="CATEGORY">{SCOPE_LABELS.CATEGORY}</option>
                <option value="STORE">{SCOPE_LABELS.STORE}</option>
              </select>
            </div>

            {scope === 'CATEGORY' ? (
              <div className="space-y-2">
                <Label htmlFor="rule-category">Categoria</Label>
                <select
                  id="rule-category"
                  value={categoryName}
                  onChange={(event) => setCategoryName(event.target.value)}
                  disabled={pending}
                  className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
                >
                  {categories.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="rule-basis">Como cobra</Label>
              <select
                id="rule-basis"
                value={basis}
                onChange={(event) => setBasis(event.target.value as CostRuleBasis)}
                disabled={pending}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
              >
                <option value="PER_UNIT">Valor fixo por unidade</option>
                <option value="PERCENT_OF_PRICE">Percentual do preço</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rule-value">
                {basis === 'PER_UNIT' ? 'Valor (R$)' : 'Percentual (%)'}
              </Label>
              <Input
                id="rule-value"
                inputMode="decimal"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder={basis === 'PER_UNIT' ? '3,50' : '8'}
                disabled={pending}
                autoComplete="off"
              />
            </div>
          </div>

          <ConditionPicker
            methods={methods}
            channels={channels}
            onMethods={setMethods}
            onChannels={setChannels}
            disabled={pending}
          />

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Criar regra
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
