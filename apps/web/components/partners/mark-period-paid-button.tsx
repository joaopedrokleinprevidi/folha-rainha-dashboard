'use client';

import * as React from 'react';
import { BadgeCheck, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { markPeriodPaid } from '@/app/(dashboard)/partners/payouts/actions';
import { formatPeriod } from '@/components/partners/commission-labels';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';

interface MarkPeriodPaidButtonProps {
  partnerId: string;
  partnerName: string;
  /** "YYYY-MM" — the same bucket the ledger stores. */
  period: string;
  /** Pendente + aprovada: what this click is about to settle. */
  owed: number;
  label?: string;
}

/**
 * Settles a partner's month. Behind a confirmation because it is a statement
 * that money left the account, and the dialog spells out exactly whose month
 * and how much before the click counts.
 *
 * A second click is harmless — the API only moves entries still unsettled — so
 * the toast reports how many lançamentos actually changed rather than assuming.
 */
export function MarkPeriodPaidButton({
  partnerId,
  partnerName,
  period,
  owed,
  label = 'Marcar como pago',
}: MarkPeriodPaidButtonProps) {
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await markPeriodPaid(partnerId, period);

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      setOpen(false);
      if (result.updated === 0) {
        toast.info('Nenhuma comissão em aberto neste mês — nada foi alterado.');
        return;
      }
      toast.success(
        `${result.updated} ${result.updated === 1 ? 'comissão marcada' : 'comissões marcadas'} como paga para ${partnerName}.`,
      );
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Closing mid-save would hide a failure that still needs to be read.
        if (!pending) setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <BadgeCheck aria-hidden />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar pagamento</DialogTitle>
          <DialogDescription>
            Marca como <strong className="font-medium text-foreground">paga</strong> toda comissão
            pendente ou aprovada de {partnerName} em {formatPeriod(period).toLowerCase()}.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border bg-muted/40 px-4 py-3">
          <p className="text-xs tracking-wide text-muted-foreground uppercase">Valor a pagar</p>
          <p className="tabular font-display text-2xl text-foreground">{formatCurrency(owed)}</p>
        </div>

        <p className="text-xs text-muted-foreground">
          O painel não movimenta dinheiro: o repasse é feito por fora e este registro é o que passa
          a constar no histórico do parceiro.
        </p>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>
              Cancelar
            </Button>
          </DialogClose>
          <Button type="button" onClick={confirm} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Confirmar pagamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
