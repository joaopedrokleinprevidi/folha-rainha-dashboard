'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarRange, X } from 'lucide-react';

import {
  DEFAULT_ORDER_SORT,
  ORDER_SORT_LABELS,
  ORDER_SORTS,
  PERIOD_PRESETS,
  matchPeriod,
  periodRange,
} from '@/components/orders/order-filter-options';
import {
  FULFILLMENT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ALL = 'all';

/**
 * Every filter on /orders writes straight into the URL, so a filtered view is
 * shareable and the back button behaves. The Server Component re-reads the
 * params and refetches — nothing is mirrored into local state.
 */
export function OrderFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const status = searchParams.get('status') ?? ALL;
  const paymentStatus = searchParams.get('paymentStatus') ?? ALL;
  const fulfillmentStatus = searchParams.get('fulfillmentStatus') ?? ALL;
  const sort = searchParams.get('sort') ?? DEFAULT_ORDER_SORT;
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const period = matchPeriod(from, to);

  const hasFilters =
    status !== ALL ||
    paymentStatus !== ALL ||
    fulfillmentStatus !== ALL ||
    sort !== DEFAULT_ORDER_SORT ||
    period !== 'all' ||
    Boolean(searchParams.get('search'));

  function apply(patch: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    // Any change to the result set invalidates the current page number.
    params.delete('page');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function onPeriodChange(value: string) {
    if (value === 'custom') return;
    const preset = PERIOD_PRESETS.find((item) => item.value === value);
    const range = periodRange(preset?.days ?? null);
    apply({ from: range?.from ?? null, to: range?.to ?? null });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={period} onValueChange={onPeriodChange}>
        <SelectTrigger size="sm" className="w-[8.5rem]" aria-label="Período">
          <CalendarRange className="size-4" aria-hidden />
          <SelectValue className="min-w-0 truncate" />
        </SelectTrigger>
        <SelectContent>
          {PERIOD_PRESETS.map((preset) => (
            <SelectItem key={preset.value} value={preset.value}>
              {preset.label}
            </SelectItem>
          ))}
          {period === 'custom' ? <SelectItem value="custom">Personalizado</SelectItem> : null}
        </SelectContent>
      </Select>

      <FilterSelect
        triggerLabel="Situação"
        allLabel="Todas as situações"
        value={status}
        options={ORDER_STATUS_LABELS}
        className="w-[9.5rem]"
        onChange={(value) => apply({ status: value })}
      />

      <FilterSelect
        triggerLabel="Pagamento"
        allLabel="Todos os pagamentos"
        value={paymentStatus}
        options={PAYMENT_STATUS_LABELS}
        className="w-[11rem]"
        onChange={(value) => apply({ paymentStatus: value })}
      />

      <FilterSelect
        triggerLabel="Envio"
        allLabel="Todos os envios"
        value={fulfillmentStatus}
        options={FULFILLMENT_STATUS_LABELS}
        className="w-[11rem]"
        onChange={(value) => apply({ fulfillmentStatus: value })}
      />

      <Select
        value={sort}
        onValueChange={(value) => apply({ sort: value === DEFAULT_ORDER_SORT ? null : value })}
      >
        <SelectTrigger size="sm" className="w-[9.5rem]" aria-label="Ordenar pedidos">
          <SelectValue className="min-w-0 truncate" />
        </SelectTrigger>
        <SelectContent>
          {ORDER_SORTS.map((value) => (
            <SelectItem key={value} value={value}>
              {ORDER_SORT_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasFilters ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            apply({
              search: null,
              status: null,
              paymentStatus: null,
              fulfillmentStatus: null,
              from: null,
              to: null,
              sort: null,
            })
          }
        >
          <X />
          Limpar
        </Button>
      ) : null}
    </div>
  );
}

interface FilterSelectProps<T extends string> {
  /** What the closed trigger reads while nothing is selected. */
  triggerLabel: string;
  allLabel: string;
  value: string;
  options: Record<T, string>;
  className?: string;
  onChange: (value: string | null) => void;
}

function FilterSelect<T extends string>({
  triggerLabel,
  allLabel,
  value,
  options,
  className,
  onChange,
}: FilterSelectProps<T>) {
  const entries = Object.entries(options) as Array<[T, string]>;
  const selected = value === ALL ? triggerLabel : (options[value as T] ?? triggerLabel);

  return (
    <Select value={value} onValueChange={(next) => onChange(next === ALL ? null : next)}>
      <SelectTrigger
        size="sm"
        aria-label={triggerLabel}
        className={cn(className, value !== ALL && 'border-primary/40 text-foreground')}
      >
        {/* Passing children keeps the trigger short: the full option label can
            be much longer than the control that has to hold it. */}
        <SelectValue className="min-w-0">
          <span className="truncate">{selected}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {entries.map(([key, optionLabel]) => (
          <SelectItem key={key} value={key}>
            {optionLabel}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
