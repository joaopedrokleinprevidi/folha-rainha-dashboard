'use client';

import { useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CalendarRange } from 'lucide-react';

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
import {
  DASHBOARD_RANGES,
  DEFAULT_DASHBOARD_RANGE,
  RANGE_LABELS,
  type DashboardRange,
} from './range-options';

interface RangePickerProps {
  /** The window currently rendered, already normalised by the page. */
  range: DashboardRange;
  from?: string;
  to?: string;
  className?: string;
}

const PRESETS = DASHBOARD_RANGES.filter((value) => value !== 'custom');

/**
 * Writes the selected period into the URL, which is the single source of truth
 * for everything the page fetches. Navigation runs inside a transition so the
 * current numbers stay on screen (dimmed) while the new ones are fetched.
 */
export function RangePicker({ range, from = '', to = '', className }: RangePickerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  const [mode, setMode] = useState<DashboardRange>(range);
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);

  // Back/forward navigation changes the props without going through the
  // handlers below, so the local draft is realigned during render.
  const [applied, setApplied] = useState({ range, from, to });
  if (applied.range !== range || applied.from !== from || applied.to !== to) {
    setApplied({ range, from, to });
    setMode(range);
    setStart(from);
    setEnd(to);
  }

  function navigate(next: DashboardRange, nextFrom: string, nextTo: string) {
    const params = new URLSearchParams();
    if (next !== DEFAULT_DASHBOARD_RANGE) params.set('range', next);
    if (next === 'custom') {
      params.set('from', nextFrom);
      params.set('to', nextTo);
    }
    const query = params.toString();
    startTransition(() => {
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  function handlePresetChange(value: string) {
    const next = value as DashboardRange;
    setMode(next);

    if (next !== 'custom') {
      navigate(next, '', '');
      return;
    }
    // "Personalizado" only becomes a real window once both ends are filled in.
    if (start && end) navigate('custom', start, end);
  }

  function handleBoundChange(field: 'from' | 'to', value: string) {
    const nextFrom = field === 'from' ? value : start;
    const nextTo = field === 'to' ? value : end;

    if (field === 'from') setStart(value);
    else setEnd(value);

    if (nextFrom && nextTo) navigate('custom', nextFrom, nextTo);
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
        <SelectTrigger size="sm" className="w-[170px]" aria-label="Período analisado">
          <CalendarRange aria-hidden />
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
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
        <div className="flex items-center gap-2">
          <Input
            type="date"
            value={start}
            onChange={(event) => handleBoundChange('from', event.target.value)}
            className="h-8 w-[152px] px-2.5 text-sm"
            aria-label="Data inicial"
          />
          <span className="text-xs text-muted-foreground">até</span>
          <Input
            type="date"
            value={end}
            onChange={(event) => handleBoundChange('to', event.target.value)}
            className="h-8 w-[152px] px-2.5 text-sm"
            aria-label="Data final"
          />
        </div>
      ) : null}
    </div>
  );
}
