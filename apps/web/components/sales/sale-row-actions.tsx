'use client';

import * as React from 'react';
import Link from 'next/link';
import { Ellipsis, ExternalLink, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { deleteManualSale } from '@/app/(dashboard)/sales/actions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface SaleRowActionsProps {
  orderId: string;
  number: number;
  isOnDemand: boolean;
}

/**
 * A lançamento typed in by mistake has to be removable: it moved stock and it
 * moved the month's revenue, and this screen is the only place that can undo
 * it. The API deletes it inside one transaction, putting the consumed stock
 * back and letting the items, the coupon link and the commissions cascade —
 * so there is nothing to "estornar", only to remove.
 *
 * Behind a confirm, because it is genuinely irreversible.
 */
export function SaleRowActions({ orderId, number, isOnDemand }: SaleRowActionsProps) {
  const [confirming, setConfirming] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  function handleDelete(): void {
    startTransition(async () => {
      const result = await deleteManualSale(orderId);

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(`Lançamento #${number} excluído.`);
      setConfirming(false);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground"
            aria-label={`Ações do lançamento número ${number}`}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/orders/${orderId}`}>
              <ExternalLink />
              Abrir pedido
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
            <Trash2 />
            Excluir lançamento
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir o lançamento #{number}?</DialogTitle>
            <DialogDescription>
              A venda sai do faturamento e some do histórico do cliente.{' '}
              {isOnDemand
                ? 'Como o pedido foi feito sob demanda, nenhuma unidade volta para o estoque.'
                : 'As unidades vendidas voltam para o estoque.'}{' '}
              Não dá para desfazer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Excluir lançamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
