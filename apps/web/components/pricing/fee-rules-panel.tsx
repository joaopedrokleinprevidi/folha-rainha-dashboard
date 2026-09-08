'use client';

import * as React from 'react';
import { Loader2, Pencil, Plus, ReceiptText, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  deleteFeeRule,
  seedBrazilFeeRules,
} from '@/app/(dashboard)/pricing/fees/actions';
import { FeeRuleDialog } from '@/components/pricing/fee-rule-dialog';
import {
  PAYMENT_METHOD_LABELS,
  formatPercentValue,
} from '@/components/pricing/pricing-options';
import { EmptyState } from '@/components/shared/empty-state';
import { Money } from '@/components/shared/money';
import {
  TableShell,
  TableToolbar,
} from '@/components/shared/data-table-shell';
import { Badge } from '@/components/ui/badge';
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
import type { PaymentFeeRuleDto } from '@/types/api';

/**
 * The store's acquirer price list.
 *
 * With no rules the profit screen counts every payment fee as zero, which is
 * why the empty state here is a call to action and not a shrug: the seed button
 * gets a store from "wrong by an unknown amount" to "wrong by a little, and
 * labelled as an estimate" in one click.
 */
export function FeeRulesPanel({ rules }: { rules: PaymentFeeRuleDto[] }) {
  const [editing, setEditing] = React.useState<PaymentFeeRuleDto | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [confirming, setConfirming] = React.useState<PaymentFeeRuleDto | null>(null);
  const [pending, startTransition] = React.useTransition();

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(rule: PaymentFeeRuleDto) {
    setEditing(rule);
    setFormOpen(true);
  }

  function handleSeed() {
    startTransition(async () => {
      const result = await seedBrazilFeeRules();
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    });
  }

  function handleDelete() {
    const rule = confirming;
    if (!rule) return;

    startTransition(async () => {
      const result = await deleteFeeRule(rule.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setConfirming(null);
      toast.success(result.message);
    });
  }

  if (rules.length === 0) {
    return (
      <>
        <EmptyState
          icon={<ReceiptText />}
          title="Nenhuma regra de taxa cadastrada"
          description="Nenhuma plataforma informa quanto o adquirente cobrou de cada venda — Nuvemshop, Shopify, nenhuma. Enquanto não houver uma regra aqui, o painel conta a taxa de pagamento como zero e o lucro aparece maior do que é."
          action={
            <div className="flex flex-col items-center gap-3">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button onClick={handleSeed} disabled={pending}>
                  {pending ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <Sparkles aria-hidden />
                  )}
                  Usar taxas padrão do Brasil
                </Button>
                <Button variant="outline" onClick={openCreate}>
                  <Plus aria-hidden />
                  Criar regra
                </Button>
              </div>
              <p className="max-w-sm text-xs text-muted-foreground">
                As taxas padrão são médias de mercado (Pix, débito, crédito à vista e
                parcelado, boleto). Servem para começar — confira cada uma no extrato do seu
                adquirente e ajuste.
              </p>
            </div>
          }
        />

        <FeeRuleDialog open={formOpen} onOpenChange={setFormOpen} rule={null} />
      </>
    );
  }

  return (
    <>
      <TableShell>
        <TableToolbar>
          <p className="text-xs text-muted-foreground">
            {formatNumber(rules.length)}{' '}
            {rules.length === 1 ? 'regra cadastrada' : 'regras cadastradas'} · a mais
            específica que casar com o pedido é a que vale.
          </p>
          <Button size="sm" onClick={openCreate}>
            <Plus aria-hidden />
            Nova regra
          </Button>
        </TableToolbar>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Regra</TableHead>
              <TableHead>Método</TableHead>
              <TableHead>Bandeira</TableHead>
              <TableHead>Parcelas</TableHead>
              <TableHead className="text-right">%</TableHead>
              <TableHead className="text-right">Fixo</TableHead>
              <TableHead className="text-right">Prioridade</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead className="text-right">Pedidos 90d</TableHead>
              <TableHead className="w-24 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rules.map((rule) => (
              <TableRow key={rule.id} className={cn(!rule.isActive && 'opacity-70')}>
                <TableCell className="max-w-[20rem]">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {rule.label}
                  </span>
                  {rule.gateway || rule.notes ? (
                    <span className="block truncate text-xs text-muted-foreground">
                      {[rule.gateway, rule.notes].filter(Boolean).join(' · ')}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-sm">{PAYMENT_METHOD_LABELS[rule.method]}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {rule.cardBrand ?? 'Todas'}
                </TableCell>
                <TableCell className="tabular text-sm text-muted-foreground">
                  {describeInstallments(rule.installmentsMin, rule.installmentsMax)}
                </TableCell>
                <TableCell className="tabular text-right text-sm">
                  {formatPercentValue(rule.percentFee)}
                </TableCell>
                <TableCell className="text-right text-sm">
                  <Money value={rule.fixedFee} />
                </TableCell>
                <TableCell className="tabular text-right text-sm text-muted-foreground">
                  {formatNumber(rule.priority)}
                </TableCell>
                <TableCell>
                  <Badge variant={rule.isActive ? 'success' : 'outline'}>
                    {rule.isActive ? 'Ativa' : 'Inativa'}
                  </Badge>
                </TableCell>
                <TableCell className="tabular text-right text-sm">
                  {rule.matchedOrders90d === 0 ? (
                    <Tooltip>
                      <TooltipTrigger className="cursor-help text-muted-foreground">
                        0
                      </TooltipTrigger>
                      <TooltipContent>
                        Nenhum pedido dos últimos 90 dias casou com esta regra. Ou nada foi
                        vendido assim, ou outra regra mais específica venceu.
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    formatNumber(rule.matchedOrders90d)
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      onClick={() => openEdit(rule)}
                      aria-label={`Editar ${rule.label}`}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      onClick={() => setConfirming(rule)}
                      aria-label={`Excluir ${rule.label}`}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableShell>

      <FeeRuleDialog open={formOpen} onOpenChange={setFormOpen} rule={editing} />

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir regra de taxa</DialogTitle>
            <DialogDescription>
              {confirming
                ? `"${confirming.label}" some da lista. Os pedidos que casavam com ela passam a ser calculados por outra regra — ou sem taxa nenhuma, se não houver outra.`
                : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
              Excluir regra
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** How a rule's instalment window reads to someone who is not a developer. */
function describeInstallments(min: number | null, max: number | null): string {
  if (min === null && max === null) return 'Todas';
  if (min !== null && max !== null) return min === max ? `${min}x` : `${min}x a ${max}x`;
  if (min !== null) return `${min}x ou mais`;
  return `até ${max}x`;
}
