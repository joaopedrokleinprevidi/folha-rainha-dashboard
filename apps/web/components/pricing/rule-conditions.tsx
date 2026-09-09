'use client';

import {
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS,
} from '@/components/pricing/pricing-options';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { OrderChannel, PaymentMethodKind } from '@/types/api';

/**
 * As condições de uma regra de custo, escolhidas e depois mostradas.
 *
 * Uma regra sem condição incide em toda venda. Com condições, ela só entra
 * quando a venda casa — "taxa do Pix" não pode tocar uma venda no cartão, e
 * "comissão da parceira" não pode tocar uma venda que veio da loja online.
 *
 * O picker e os badges vivem no mesmo arquivo de propósito: a lista que a tela
 * de regras EXIBE tem que ser a mesma que o modal de lote CRIA, senão uma regra
 * condicional aparece como se valesse para tudo — e uma tela que esconde a
 * condição é pior do que uma tela que não tem o recurso.
 */

const METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethodKind[];
const CHANNELS = Object.keys(ORDER_CHANNEL_LABELS) as OrderChannel[];

interface ConditionPickerProps {
  methods: PaymentMethodKind[];
  channels: OrderChannel[];
  onMethods: (value: PaymentMethodKind[]) => void;
  onChannels: (value: OrderChannel[]) => void;
  disabled?: boolean;
  className?: string;
}

export function ConditionPicker({
  methods,
  channels,
  onMethods,
  onChannels,
  disabled,
  className,
}: ConditionPickerProps) {
  return (
    <div className={cn('space-y-2.5 rounded-lg border bg-muted/40 p-3', className)}>
      <div>
        <p className="text-sm font-medium">Condições (opcional)</p>
        <p className="text-xs text-muted-foreground">
          Sem nada marcado, o custo incide em toda venda. Marcando, ele só entra quando a
          venda casa — é assim que uma taxa de Pix ou uma comissão de Instagram convivem no
          mesmo catálogo sem contaminar as vendas que não são delas.
        </p>
      </div>

      <ChipGroup
        legend="Meio de pagamento"
        options={METHODS}
        labels={PAYMENT_METHOD_LABELS}
        selected={methods}
        onToggle={(value) => onMethods(toggle(methods, value))}
        disabled={disabled}
      />

      <ChipGroup
        legend="Canal da venda"
        options={CHANNELS}
        labels={ORDER_CHANNEL_LABELS}
        selected={channels}
        onToggle={(value) => onChannels(toggle(channels, value))}
        disabled={disabled}
      />
    </div>
  );
}

/** O que a lista de regras mostra. Sem condição, nada é impresso. */
export function ConditionBadges({
  paymentMethods,
  channels,
}: {
  paymentMethods: PaymentMethodKind[];
  channels: OrderChannel[];
}) {
  if (paymentMethods.length === 0 && channels.length === 0) return null;

  return (
    <span className="flex flex-wrap items-center gap-1">
      {paymentMethods.map((method) => (
        <Badge key={method} variant="secondary">
          {PAYMENT_METHOD_LABELS[method]}
        </Badge>
      ))}
      {channels.map((channel) => (
        <Badge key={channel} variant="outline">
          {ORDER_CHANNEL_LABELS[channel]}
        </Badge>
      ))}
    </span>
  );
}

function ChipGroup<T extends string>({
  legend,
  options,
  labels,
  selected,
  onToggle,
  disabled,
}: {
  legend: string;
  options: T[];
  labels: Record<T, string>;
  selected: T[];
  onToggle: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{legend}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onToggle(option)}
              className={cn(
                'rounded-md border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50',
                active
                  ? 'border-transparent bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted',
              )}
            >
              {labels[option]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}
