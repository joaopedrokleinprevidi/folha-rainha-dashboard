'use client';

import * as React from 'react';
import { Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { updateCouponCommission } from '@/app/(dashboard)/partners/coupons/actions';
import {
  COMMISSION_BASES,
  COMMISSION_BASIS_HINTS,
  COMMISSION_BASIS_LABELS,
  formatCouponValue,
} from '@/components/partners/commission-labels';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { CommissionBasis, CouponDto, CouponInput } from '@/types/api';

/** Radix Select has no empty value, so "sem parceiro" needs a sentinel. */
const NO_PARTNER = 'none';

export interface PartnerOption {
  id: string;
  name: string;
}

interface CouponCommissionDialogProps {
  coupon: CouponDto;
  partners: PartnerOption[];
  trigger: React.ReactNode;
}

/** "10,5" and "10.5" are the same rate to someone typing in Portuguese. */
function parsePercent(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return 'invalid';
  return Math.round(parsed * 100) / 100;
}

function toPercentField(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',');
}

/**
 * The only three coupon fields we own: parceiro, base e percentual.
 *
 * Everything else on the coupon — código, valor, validade, se está ativo — is
 * managed na loja and only read here, which is why none of it is editable.
 *
 * Only changed fields are sent. That matters: attaching a partner while leaving
 * the percentual untouched is what lets the API fall back to the comissão
 * padrão do parceiro, and sending an unchanged null would silently block it.
 */
export function CouponCommissionDialog({
  coupon,
  partners,
  trigger,
}: CouponCommissionDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [partnerId, setPartnerId] = React.useState(coupon.partnerId ?? NO_PARTNER);
  const [basis, setBasis] = React.useState<CommissionBasis>(coupon.commissionBasis);
  const [percent, setPercent] = React.useState(() => toPercentField(coupon.commissionPercent));
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  function onOpenChange(next: boolean) {
    if (pending) return;
    // Reopening always starts from what the server currently holds.
    if (next) {
      setPartnerId(coupon.partnerId ?? NO_PARTNER);
      setBasis(coupon.commissionBasis);
      setPercent(toPercentField(coupon.commissionPercent));
      setError(null);
    }
    setOpen(next);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsedPercent = parsePercent(percent);
    if (parsedPercent === 'invalid') {
      setError('A comissão precisa ser um número entre 0 e 100.');
      return;
    }

    const nextPartnerId = partnerId === NO_PARTNER ? null : partnerId;
    const input: CouponInput = {};
    if (nextPartnerId !== coupon.partnerId) input.partnerId = nextPartnerId;
    if (basis !== coupon.commissionBasis) input.commissionBasis = basis;
    if (parsedPercent !== coupon.commissionPercent) input.commissionPercent = parsedPercent;

    if (Object.keys(input).length === 0) {
      setOpen(false);
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = await updateCouponCommission(coupon.id, input, coupon.partnerId);

      if (!result.ok) {
        setError(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(`Comissão do cupom ${coupon.code} atualizada.`);
      setOpen(false);
    });
  }

  const percentMissing = partnerId !== NO_PARTNER && parsePercent(percent) === null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Comissão do cupom <span className="font-mono">{coupon.code}</span>
          </DialogTitle>
          <DialogDescription>
            {formatCouponValue(coupon.type, coupon.value)} de desconto, configurado na loja. Aqui
            você define apenas quem recebe comissão por ele e quanto.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="coupon-partner">Parceiro</Label>
            <Select value={partnerId} onValueChange={setPartnerId} disabled={pending}>
              <SelectTrigger id="coupon-partner" className="w-full">
                <SelectValue className="min-w-0 truncate" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_PARTNER}>Sem parceiro</SelectItem>
                {partners.map((partner) => (
                  <SelectItem key={partner.id} value={partner.id}>
                    {partner.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Sem parceiro, o cupom continua funcionando na loja — só não gera comissão.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="coupon-basis">Base da comissão</Label>
            <Select
              value={basis}
              onValueChange={(value) => setBasis(value as CommissionBasis)}
              disabled={pending}
            >
              <SelectTrigger id="coupon-basis" className="w-full">
                <SelectValue className="min-w-0 truncate" />
              </SelectTrigger>
              <SelectContent>
                {COMMISSION_BASES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {COMMISSION_BASIS_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{COMMISSION_BASIS_HINTS[basis]}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="coupon-percent">Comissão (%)</Label>
            <Input
              id="coupon-percent"
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              inputMode="decimal"
              maxLength={6}
              disabled={pending}
              placeholder="10"
              className="tabular sm:w-40"
            />
            <p className="text-xs text-muted-foreground">
              {percentMissing
                ? 'Em branco, o cupom assume a comissão padrão do parceiro; se ele não tiver uma, nada é gerado.'
                : 'Vale para as vendas já registradas também — o extrato é recalculado ao salvar.'}
            </p>
          </div>

          {error ? (
            <p className="flex items-start gap-2 text-sm text-destructive" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
