'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  createFeeRule,
  updateFeeRule,
} from '@/app/(dashboard)/pricing/fees/actions';
import { PAYMENT_METHOD_LABELS } from '@/components/pricing/pricing-options';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { cn } from '@/lib/utils';
import type { PaymentFeeRuleDto, PaymentFeeRuleInput, PaymentMethodKind } from '@/types/api';

/**
 * Create / edit form for one acquirer rule.
 *
 * Everything optional is genuinely optional: a rule with no gateway, no brand
 * and no instalment range is a catch-all for its method, and that is usually
 * the right first rule. The matching itself belongs to the engine — this form
 * only describes what to match.
 */

interface FeeRuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null opens the form empty, for a new rule. */
  rule: PaymentFeeRuleDto | null;
}

interface FormState {
  label: string;
  method: PaymentMethodKind;
  gateway: string;
  cardBrand: string;
  installmentsMin: string;
  installmentsMax: string;
  percentFee: string;
  fixedFee: string;
  priority: string;
  isActive: 'true' | 'false';
  notes: string;
}

const EMPTY: FormState = {
  label: '',
  method: 'PIX',
  gateway: '',
  cardBrand: '',
  installmentsMin: '',
  installmentsMax: '',
  percentFee: '',
  fixedFee: '0',
  priority: '0',
  isActive: 'true',
  notes: '',
};

function toForm(rule: PaymentFeeRuleDto | null): FormState {
  if (!rule) return EMPTY;

  return {
    label: rule.label,
    method: rule.method,
    gateway: rule.gateway ?? '',
    cardBrand: rule.cardBrand ?? '',
    installmentsMin: rule.installmentsMin === null ? '' : String(rule.installmentsMin),
    installmentsMax: rule.installmentsMax === null ? '' : String(rule.installmentsMax),
    percentFee: numberToInput(rule.percentFee),
    fixedFee: numberToInput(rule.fixedFee),
    priority: String(rule.priority),
    isActive: rule.isActive ? 'true' : 'false',
    notes: rule.notes ?? '',
  };
}

export function FeeRuleDialog({ open, onOpenChange, rule }: FeeRuleDialogProps) {
  const [form, setForm] = React.useState<FormState>(() => toForm(rule));
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  // Opening the dialog always loads the rule it was opened for — including the
  // empty one — so a create that just succeeded never leaves its values behind
  // in the next "Nova regra". Realigned during render rather than in an effect,
  // which would render the stale form once first.
  const editingId = rule?.id ?? null;
  const [session, setSession] = React.useState({ open, id: editingId });
  if (session.open !== open || session.id !== editingId) {
    setSession({ open, id: editingId });
    if (open) {
      setForm(toForm(rule));
      setError(null);
    }
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const parsed = toInput(form);
    if ('message' in parsed) {
      setError(parsed.message);
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = rule
        ? await updateFeeRule(rule.id, parsed.input)
        : await createFeeRule(parsed.input);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      toast.success(result.message);
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{rule ? 'Editar regra de taxa' : 'Nova regra de taxa'}</DialogTitle>
          <DialogDescription>
            A regra mais específica que casar com o pedido é a que vale. Deixe um campo em
            branco para ele não entrar na comparação.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Nome da regra" htmlFor="fee-label">
            <Input
              id="fee-label"
              value={form.label}
              onChange={(event) => set('label', event.target.value)}
              placeholder="Crédito parcelado 2 a 6x"
              required
              maxLength={120}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Meio de pagamento" htmlFor="fee-method">
              <Select
                value={form.method}
                onValueChange={(value) => set('method', value as PaymentMethodKind)}
              >
                <SelectTrigger id="fee-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    Object.entries(PAYMENT_METHOD_LABELS) as Array<
                      [PaymentMethodKind, string]
                    >
                  ).map(([value, optionLabel]) => (
                    <SelectItem key={value} value={value}>
                      {optionLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Situação" htmlFor="fee-active">
              <Select
                value={form.isActive}
                onValueChange={(value) => set('isActive', value as 'true' | 'false')}
              >
                <SelectTrigger id="fee-active" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">Ativa</SelectItem>
                  <SelectItem value="false">Inativa</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field label="Bandeira" htmlFor="fee-brand" hint="opcional">
              <Input
                id="fee-brand"
                value={form.cardBrand}
                onChange={(event) => set('cardBrand', event.target.value)}
                placeholder="Visa"
                maxLength={60}
              />
            </Field>

            <Field label="Adquirente / gateway" htmlFor="fee-gateway" hint="opcional">
              <Input
                id="fee-gateway"
                value={form.gateway}
                onChange={(event) => set('gateway', event.target.value)}
                placeholder="Mercado Pago"
                maxLength={80}
              />
            </Field>

            <Field label="Parcelas de" htmlFor="fee-min" hint="opcional">
              <Input
                id="fee-min"
                inputMode="numeric"
                value={form.installmentsMin}
                onChange={(event) => set('installmentsMin', event.target.value)}
                placeholder="2"
                className="tabular"
              />
            </Field>

            <Field label="Parcelas até" htmlFor="fee-max" hint="opcional">
              <Input
                id="fee-max"
                inputMode="numeric"
                value={form.installmentsMax}
                onChange={(event) => set('installmentsMax', event.target.value)}
                placeholder="6"
                className="tabular"
              />
            </Field>

            <Field label="Taxa percentual (%)" htmlFor="fee-percent">
              <Input
                id="fee-percent"
                inputMode="decimal"
                value={form.percentFee}
                onChange={(event) => set('percentFee', event.target.value)}
                placeholder="4,59"
                className="tabular"
                required
              />
            </Field>

            <Field label="Taxa fixa (R$)" htmlFor="fee-fixed">
              <Input
                id="fee-fixed"
                inputMode="decimal"
                value={form.fixedFee}
                onChange={(event) => set('fixedFee', event.target.value)}
                placeholder="0,39"
                className="tabular"
                required
              />
            </Field>

            <Field
              label="Prioridade"
              htmlFor="fee-priority"
              hint="maior vence em caso de empate"
            >
              <Input
                id="fee-priority"
                inputMode="numeric"
                value={form.priority}
                onChange={(event) => set('priority', event.target.value)}
                className="tabular"
              />
            </Field>
          </div>

          <Field label="Observações" htmlFor="fee-notes" hint="opcional">
            <textarea
              id="fee-notes"
              value={form.notes}
              onChange={(event) => set('notes', event.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="Confirmado no extrato de março."
              className={cn(
                'flex w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground md:text-sm',
                'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
              )}
            />
          </Field>

          {error ? (
            <p className="rounded-md bg-destructive/12 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {rule ? 'Salvar alterações' : 'Criar regra'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
      </Label>
      {children}
    </div>
  );
}

// --- Parsing ---------------------------------------------------------------

type Parsed = { input: PaymentFeeRuleInput } | { message: string };

function toInput(form: FormState): Parsed {
  const label = form.label.trim();
  if (!label) return { message: 'Dê um nome à regra.' };

  const percentFee = parseDecimal(form.percentFee);
  if (percentFee === null || percentFee < 0 || percentFee > 100) {
    return { message: 'Informe uma taxa percentual entre 0 e 100.' };
  }

  const fixedFee = parseDecimal(form.fixedFee);
  if (fixedFee === null || fixedFee < 0) {
    return { message: 'Informe uma taxa fixa igual ou maior que zero.' };
  }

  const priority = parseInteger(form.priority);
  if (priority === null) return { message: 'A prioridade precisa ser um número inteiro.' };

  const installmentsMin = optionalInstallments(form.installmentsMin);
  if (installmentsMin === 'invalid') {
    return { message: 'O número inicial de parcelas precisa estar entre 1 e 36.' };
  }

  const installmentsMax = optionalInstallments(form.installmentsMax);
  if (installmentsMax === 'invalid') {
    return { message: 'O número final de parcelas precisa estar entre 1 e 36.' };
  }

  if (
    installmentsMin !== null &&
    installmentsMax !== null &&
    installmentsMin > installmentsMax
  ) {
    return { message: 'O número final de parcelas deve ser maior ou igual ao inicial.' };
  }

  return {
    input: {
      label,
      method: form.method,
      // An empty text field means "does not take part in the matching", which
      // the API spells as null.
      gateway: form.gateway.trim() || null,
      cardBrand: form.cardBrand.trim() || null,
      installmentsMin,
      installmentsMax,
      percentFee,
      fixedFee,
      priority,
      isActive: form.isActive === 'true',
      notes: form.notes.trim() || null,
    },
  };
}

/** Accepts "4,59" and "4.59" alike — a Brazilian keyboard types the comma. */
function parseDecimal(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
}

function parseInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;

  const value = Number(trimmed);
  return Number.isInteger(value) ? value : null;
}

const MAX_INSTALLMENTS = 36;

function optionalInstallments(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > MAX_INSTALLMENTS) return 'invalid';
  return value;
}

/** Percentages are Decimal(6,3); trailing zeros only make the field noisy. */
function numberToInput(value: number): string {
  return String(value).replace('.', ',');
}
