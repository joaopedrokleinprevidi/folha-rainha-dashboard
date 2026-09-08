'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Printer, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface PickingControlsProps {
  /** Applied window, already normalised by the page. Empty means "hoje". */
  from: string;
  to: string;
}

/**
 * The batch's window, plus the button this screen exists for.
 *
 * No params at all means today, which is the answer nine mornings out of ten:
 * "Hoje" therefore clears the URL rather than writing today's date into it, so
 * the page keeps meaning "today" when it is opened again tomorrow.
 */
export function PickingControls({ from, to }: PickingControlsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  const [start, setStart] = React.useState(from);
  const [end, setEnd] = React.useState(to);

  // Back/forward navigation changes the props without going through the
  // handlers below, so the local draft is realigned during render.
  const [applied, setApplied] = React.useState({ from, to });
  if (applied.from !== from || applied.to !== to) {
    setApplied({ from, to });
    setStart(from);
    setEnd(to);
  }

  function navigate(nextFrom: string, nextTo: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (nextFrom) params.set('from', nextFrom);
    else params.delete('from');
    if (nextTo) params.set('to', nextTo);
    else params.delete('to');
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  function handleChange(field: 'from' | 'to', value: string) {
    if (field === 'from') setStart(value);
    else setEnd(value);
    navigate(field === 'from' ? value : start, field === 'to' ? value : end);
  }

  return (
    <div
      data-picking-no-print
      className={cn('flex flex-wrap items-center gap-2 transition-opacity', pending && 'opacity-60')}
      aria-busy={pending}
    >
      <Input
        type="date"
        value={start}
        max={end || undefined}
        onChange={(event) => handleChange('from', event.target.value)}
        className="h-8 w-[9.5rem] px-2.5 text-sm"
        aria-label="Pedidos a partir de"
      />
      <span className="text-xs text-muted-foreground">até</span>
      <Input
        type="date"
        value={end}
        min={start || undefined}
        onChange={(event) => handleChange('to', event.target.value)}
        className="h-8 w-[9.5rem] px-2.5 text-sm"
        aria-label="Pedidos até"
      />

      {start || end ? (
        <Button variant="ghost" size="sm" onClick={() => navigate('', '')}>
          <RotateCcw aria-hidden />
          Hoje
        </Button>
      ) : null}

      <Button variant="outline" size="sm" onClick={() => window.print()}>
        <Printer aria-hidden />
        Imprimir
      </Button>
    </div>
  );
}
