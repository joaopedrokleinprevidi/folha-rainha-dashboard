'use client';

import * as React from 'react';
import { Loader2, Plus, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { createExpense } from '@/app/(dashboard)/finance/actions';
import {
  CASH_ONLY_REASON,
  DO_NOT_ENTER,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CATEGORY_ORDER,
} from '@/components/finance/finance-options';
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
import type { CreateExpenseInput, ExpenseCategory } from '@/types/api';

/**
 * Adding a spend.
 *
 * The form asks two questions the operator can answer — what it was, and
 * whether it repeats — and never the one they cannot: whether it reduces the
 * result. That is decided by the category, and the screen SAYS so when the
 * chosen one is cash-only, so "não é gasto do mês" never reads like a bug.
 */
export function ExpenseDialog({ month }: { month: string }) {
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const [description, setDescription] = React.useState('');
  const [category, setCategory] = React.useState<ExpenseCategory>('FERRAMENTAS');
  const [amount, setAmount] = React.useState('');
  const [recurring, setRecurring] = React.useState(false);
  const [installments, setInstallments] = React.useState('');

  const cashOnlyReason = CASH_ONLY_REASON[category];

  function reset(): void {
    setDescription('');
    setCategory('FERRAMENTAS');
    setAmount('');
    setRecurring(false);
    setInstallments('');
    setError(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const value = Number(amount.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      setError('Informe um valor válido, por exemplo 149,90.');
      return;
    }
    if (!description.trim()) {
      setError('Descreva o gasto — é como você vai reconhecê-lo depois.');
      return;
    }

    const parcels = Number(installments);
    const input: CreateExpenseInput = {
      description: description.trim(),
      category,
      amount: value,
      recurrence: recurring ? 'MONTHLY' : 'ONE_OFF',
      ...(recurring ? { startsOn: month } : { competenceMonth: month }),
      ...(!recurring && parcels >= 2 ? { installments: parcels } : {}),
    };

    setError(null);
    startTransition(async () => {
      const result = await createExpense(input);
      if (result.ok) {
        toast.success('Gasto registrado.');
        reset();
        setOpen(false);
      } else {
        setError(result.message);
        toast.error(result.message);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="size-4" aria-hidden />
          Novo gasto
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Novo gasto</DialogTitle>
          <DialogDescription>
            O que a loja pagou. A categoria decide se isso reduz o resultado do mês.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="expense-description">O que foi</Label>
            <Input
              id="expense-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Plano da Nuvemshop"
              maxLength={200}
              disabled={pending}
              autoComplete="off"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="expense-amount">Valor (R$)</Label>
              <Input
                id="expense-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="149,00"
                disabled={pending}
                autoComplete="off"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="expense-category">Categoria</Label>
              <select
                id="expense-category"
                value={category}
                onChange={(event) => setCategory(event.target.value as ExpenseCategory)}
                disabled={pending}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
              >
                {EXPENSE_CATEGORY_ORDER.map((value) => (
                  <option key={value} value={value}>
                    {EXPENSE_CATEGORY_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {cashOnlyReason ? (
            <p className="flex gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <span>
                <strong>Isso não é gasto do mês.</strong> {cashOnlyReason} Entra em
                &quot;dinheiro que saiu&quot;, mas não reduz o resultado — senão o custo
                seria contado duas vezes.
              </span>
            </p>
          ) : null}

          <div className="space-y-3 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={recurring}
                onChange={(event) => setRecurring(event.target.checked)}
                disabled={pending}
                className="size-4"
              />
              Repete todo mês
            </label>

            {!recurring ? (
              <div className="space-y-2">
                <Label htmlFor="expense-installments">Parcelas (opcional)</Label>
                <Input
                  id="expense-installments"
                  type="number"
                  min={2}
                  max={120}
                  value={installments}
                  onChange={(event) => setInstallments(event.target.value)}
                  placeholder="12"
                  disabled={pending}
                />
                <p className="text-xs text-muted-foreground">
                  Divide em uma linha por mês, cada uma com o próprio vencimento. O
                  resultado carrega uma parcela por vez.
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Vale a partir de {month}. Para mudar o valor depois, encerre este e crie
                outro — assim um mês que já fechou mantém o número com que fechou.
              </p>
            )}
          </div>

          <div className="rounded-md border border-dashed p-3">
            <p className="mb-2 text-xs font-medium">Não lance aqui:</p>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {DO_NOT_ENTER.map((item) => (
                <li key={item.what}>
                  <strong>{item.what}</strong> — {item.why}
                </li>
              ))}
            </ul>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
