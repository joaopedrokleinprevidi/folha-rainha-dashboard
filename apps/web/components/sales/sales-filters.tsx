'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarRange, X } from 'lucide-react';

import {
  PERIOD_PRESETS,
  matchPeriod,
  periodRange,
} from '@/components/orders/order-filter-options';
import { ORDER_CHANNEL_LABELS, ORDER_CHANNEL_VALUES } from '@/components/sales/sale-options';
import { PAYMENT_STATUS_LABELS } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { PaymentStatus } from '@/types/api';

const ALL = 'all';

/**
 * The filters write straight into the URL, exactly like /orders — a filtered
 * view is shareable and the back button behaves. The period presets are
 * imported rather than restated, so "7 dias" means the same span on both
 * screens and both resolve it in the store's timezone.
 */
export function SalesFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const channel = searchParams.get('channel') ?? ALL;
  const paymentStatus = searchParams.get('paymentStatus') ?? ALL;
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const period = matchPeriod(from, to);

  const hasFilters =
    channel !== ALL ||
    paymentStatus !== ALL ||
    period !== 'all' ||
    Boolean(searchParams.get('search'));

  function apply(patch: Record<string, string | null>): void {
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

  function onPeriodChange(value: string): void {
    if (value === 'custom') return;
    const preset = PERIOD_PRESETS.find((item) => item.value === value);
    const range = periodRange(preset?.days ?? null);
    apply({ from: range?.from ?? null, to: range?.to ?? null });
  }

  const paymentEntries = Object.entries(PAYMENT_STATUS_LABELS) as Array<[PaymentStatus, string]>;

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

      <Select
        value={channel}
        onValueChange={(value) => apply({ channel: value === ALL ? null : value })}
      >
        <SelectTrigger
          size="sm"
          aria-label="Canal"
          className={cn('w-[9.5rem]', channel !== ALL && 'border-primary/40 text-foreground')}
        >
          <SelectValue className="min-w-0">
            <span className="truncate">
              {channel === ALL
                ? 'Canal'
                : (ORDER_CHANNEL_LABELS[channel as keyof typeof ORDER_CHANNEL_LABELS] ?? 'Canal')}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos os canais</SelectItem>
          {ORDER_CHANNEL_VALUES.map((value) => (
            <SelectItem key={value} value={value}>
              {ORDER_CHANNEL_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={paymentStatus}
        onValueChange={(value) => apply({ paymentStatus: value === ALL ? null : value })}
      >
        <SelectTrigger
          size="sm"
          aria-label="Situação do pagamento"
          className={cn('w-[11rem]', paymentStatus !== ALL && 'border-primary/40 text-foreground')}
        >
          <SelectValue className="min-w-0">
            <span className="truncate">
              {paymentStatus === ALL
                ? 'Pagamento'
                : (PAYMENT_STATUS_LABELS[paymentStatus as PaymentStatus] ?? 'Pagamento')}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos os pagamentos</SelectItem>
          {paymentEntries.map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasFilters ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            apply({ search: null, channel: null, paymentStatus: null, from: null, to: null })
          }
        >
          <X />
          Limpar
        </Button>
      ) : null}
    </div>
  );
}
