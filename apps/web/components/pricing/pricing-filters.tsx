'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarRange, X } from 'lucide-react';

import {
  DASHBOARD_RANGES,
  DEFAULT_DASHBOARD_RANGE,
  RANGE_LABELS,
  type DashboardRange,
} from '@/components/dashboard/range-options';
import {
  ORDER_CHANNEL_LABELS,
  ORDER_SOURCE_LABELS,
  PAYMENT_METHOD_LABELS,
} from '@/components/pricing/pricing-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ALL = 'all';

const PRESETS = DASHBOARD_RANGES.filter((value) => value !== 'custom');

interface PricingFiltersProps {
  /** Already normalised by the page — never a half-filled custom window. */
  range: DashboardRange;
  from?: string;
  to?: string;
  /** Distinct categories found in the catalog. Empty hides the control. */
  categories: string[];
  className?: string;
}

/**
 * Every filter on /pricing writes straight into the URL, which is the single
 * source of truth for what the page fetches. That keeps a filtered view
 * shareable, makes the back button behave, and means nothing is mirrored into
 * local state except the two date inputs, which only become a window once both
 * ends are filled in.
 */
export function PricingFilters({
  range,
  from = '',
  to = '',
  categories,
  className,
}: PricingFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  const [mode, setMode] = React.useState<DashboardRange>(range);
  const [start, setStart] = React.useState(from);
  const [end, setEnd] = React.useState(to);

  // Back/forward navigation changes the props without going through the
  // handlers below, so the local draft is realigned during render.
  const [applied, setApplied] = React.useState({ range, from, to });
  if (applied.range !== range || applied.from !== from || applied.to !== to) {
    setApplied({ range, from, to });
    setMode(range);
    setStart(from);
    setEnd(to);
  }

  const channel = searchParams.get('channel') ?? ALL;
  const paymentMethod = searchParams.get('paymentMethod') ?? ALL;
  const category = searchParams.get('category') ?? ALL;
  const source = searchParams.get('source') ?? ALL;

  const filtered =
    range !== DEFAULT_DASHBOARD_RANGE ||
    channel !== ALL ||
    paymentMethod !== ALL ||
    category !== ALL ||
    source !== ALL;

  function apply(patch: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    // Any change to the window or the filters invalidates the page number of
    // the product table below.
    params.delete('page');
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  function handlePresetChange(value: string) {
    const next = value as DashboardRange;
    setMode(next);

    if (next !== 'custom') {
      apply({ range: next === DEFAULT_DASHBOARD_RANGE ? null : next, from: null, to: null });
      return;
    }
    // "Personalizado" only becomes a real window once both ends are filled in.
    if (start && end) apply({ range: 'custom', from: start, to: end });
  }

  function handleBoundChange(field: 'from' | 'to', value: string) {
    const nextFrom = field === 'from' ? value : start;
    const nextTo = field === 'to' ? value : end;

    if (field === 'from') setStart(value);
    else setEnd(value);

    if (nextFrom && nextTo) apply({ range: 'custom', from: nextFrom, to: nextTo });
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 transition-opacity',
        pending && 'opacity-60',
        className,
      )}
      aria-busy={pending}
    >
      <Select value={mode} onValueChange={handlePresetChange}>
        <SelectTrigger size="sm" className="w-[10.5rem]" aria-label="Período analisado">
          <CalendarRange aria-hidden />
          <SelectValue className="min-w-0 truncate" />
        </SelectTrigger>
        <SelectContent align="start">
          {PRESETS.map((value) => (
            <SelectItem key={value} value={value}>
              {RANGE_LABELS[value]}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value="custom">{RANGE_LABELS.custom}</SelectItem>
        </SelectContent>
      </Select>

      {mode === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={start}
            onChange={(event) => handleBoundChange('from', event.target.value)}
            className="h-8 w-[9.5rem] px-2.5 text-sm"
            aria-label="Data inicial"
          />
          <span className="text-xs text-muted-foreground">até</span>
          <Input
            type="date"
            value={end}
            onChange={(event) => handleBoundChange('to', event.target.value)}
            className="h-8 w-[9.5rem] px-2.5 text-sm"
            aria-label="Data final"
          />
        </div>
      ) : null}

      <FilterSelect
        triggerLabel="Canal"
        allLabel="Todos os canais"
        value={channel}
        options={ORDER_CHANNEL_LABELS}
        className="w-[9.5rem]"
        onChange={(value) => apply({ channel: value })}
      />

      <FilterSelect
        triggerLabel="Pagamento"
        allLabel="Todos os meios de pagamento"
        value={paymentMethod}
        options={PAYMENT_METHOD_LABELS}
        className="w-[10.5rem]"
        onChange={(value) => apply({ paymentMethod: value })}
      />

      {categories.length > 0 ? (
        <FilterSelect
          triggerLabel="Categoria"
          allLabel="Todas as categorias"
          value={category}
          options={Object.fromEntries(categories.map((name) => [name, name]))}
          className="w-[10.5rem]"
          onChange={(value) => apply({ category: value })}
        />
      ) : null}

      <FilterSelect
        triggerLabel="Origem"
        allLabel="Todas as origens"
        value={source}
        options={ORDER_SOURCE_LABELS}
        className="w-[10.5rem]"
        onChange={(value) => apply({ source: value })}
      />

      {filtered ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            apply({
              range: null,
              from: null,
              to: null,
              channel: null,
              paymentMethod: null,
              category: null,
              source: null,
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
