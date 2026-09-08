'use client';

import * as React from 'react';
import { Loader2, Wallet } from 'lucide-react';
import { toast } from 'sonner';

import { createCapital } from '@/app/(dashboard)/finance/actions';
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
import type { CapitalDirection } from '@/types/api';

/**
 * Money moving between the owner's pocket and the store.
 *
 * This exists so the R$ 3.000 someone puts in does not become a fake MANUAL
 * order — which the schema would happily accept, and which would then poison
 * revenue, ticket médio and the month's goal. It is not a cost and never
 * touches the result.
 */
export function CapitalDialog() {
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [direction, setDirection] = React.useState<CapitalDirection>('CONTRIBUTION');
  const [amount, setAmount] = React.useState('');
  const [occurredOn, setOccurredOn] = React.useState(
    new Date().toISOString().slice(0, 10),
  );

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const value = Number(amount.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      setError('Informe um valor válido, por exemplo 3.000,00.');
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = await createCapital({ direction, amount: value, occurredOn });
      if (result.ok) {
        toast.success(
          direction === 'CONTRIBUTION' ? 'Aporte registrado.' : 'Retirada registrada.',
        );
        setAmount('');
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
        <Button size="sm" variant="outline">
          <Wallet className="size-4" aria-hidden />
          Meu dinheiro
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Meu bolso e a loja</DialogTitle>
          <DialogDescription>
            Dinheiro seu entrando ou saindo. Não é gasto nem venda — não mexe no
            resultado do mês.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['CONTRIBUTION', 'Coloquei dinheiro meu'],
                ['WITHDRAWAL', 'Tirei dinheiro pra mim'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setDirection(value)}
                disabled={pending}
                className={`rounded-md border px-3 py-2 text-sm transition-colors ${
                  direction === value
                    ? 'border-accent bg-accent/10 font-medium'
                    : 'text-muted-foreground hover:bg-muted/60'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="capital-amount">Valor (R$)</Label>
              <Input
                id="capital-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="3.000,00"
                disabled={pending}
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="capital-date">Quando</Label>
              <Input
                id="capital-date"
                type="date"
                value={occurredOn}
                onChange={(event) => setOccurredOn(event.target.value)}
                disabled={pending}
              />
            </div>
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
