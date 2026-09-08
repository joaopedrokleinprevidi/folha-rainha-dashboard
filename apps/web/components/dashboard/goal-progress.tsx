'use client';

import Link from 'next/link';
import { Target, TrendingDown, TrendingUp } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { GoalProgress as GoalProgressData } from '@/types/api';

/** A percentage the bar can actually draw: never below 0, never past the track. */
function clamp(percent: number): number {
  return Math.min(100, Math.max(0, percent));
}

/** "62,4%" — one decimal, pt-BR, no sign (this is a level, not a change). */
function formatLevel(percent: number): string {
  return `${percent.toFixed(1).replace('.', ',')}%`;
}

/**
 * The month against its target.
 *
 * Two numbers matter and the bar carries both: how far the month has come, and
 * where a month at this point in the calendar SHOULD be. The marker is what
 * turns a bar into a verdict — 60% of the goal is triumphant on the 12th and
 * alarming on the 28th, and a bar without the marker cannot tell them apart.
 *
 * With no goal configured it says so and links to Settings. An invented target
 * would teach the owner to distrust the one number they set themselves.
 */
export function GoalProgress({ progress }: { progress: GoalProgressData }) {
  if (progress.goal === null) {
    return (
      <Card className="mb-6 gap-0 py-4">
        <CardContent className="flex flex-wrap items-center gap-x-2 gap-y-1 px-5 text-sm">
          <Target className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">
            Este mês já soma{' '}
            <span className="tabular font-medium text-foreground">
              {formatCurrency(progress.achieved)}
            </span>
            . Defina uma meta de faturamento para acompanhar o ritmo.
          </span>
          <Link
            href="/settings"
            className="font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Definir meta
          </Link>
        </CardContent>
      </Card>
    );
  }

  const percent = progress.percent ?? 0;
  const onTrack = progress.onTrack ?? false;
  const expectedPercent =
    progress.expectedByNow === null ? null : clamp((progress.expectedByNow / progress.goal) * 100);
  const Trend = onTrack ? TrendingUp : TrendingDown;

  return (
    <Card className="mb-6 gap-4 py-5">
      <CardContent className="px-5">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              <Target className="size-3.5" aria-hidden />
              Meta do mês
            </p>
            <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
              <span className="tabular font-display text-3xl leading-none text-foreground">
                {formatCurrency(progress.achieved)}
              </span>
              <span className="tabular text-sm text-muted-foreground">
                de {formatCurrency(progress.goal)}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                'tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                onTrack ? 'bg-success/12 text-success' : 'bg-warning/18 text-warning-foreground dark:text-warning',
              )}
            >
              <Trend className="size-3" aria-hidden />
              {formatLevel(percent)}
            </span>
            <span className="tabular text-xs text-muted-foreground">
              dia {progress.daysElapsed} de {progress.daysInMonth}
            </span>
          </div>
        </div>

        <div className="relative mt-4">
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={Math.round(percent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Meta do mês: ${formatLevel(percent)} de ${formatCurrency(progress.goal)}`}
          >
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-500',
                onTrack ? 'bg-success' : 'bg-warning',
              )}
              style={{ width: `${clamp(percent)}%` }}
            />
          </div>

          {expectedPercent === null ? null : (
            <Tooltip>
              <TooltipTrigger
                type="button"
                aria-label="Onde o mês deveria estar hoje"
                className="absolute -top-1 h-4.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground/70 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                style={{ left: `${expectedPercent}%` }}
              />
              <TooltipContent>
                Ritmo esperado até hoje: {formatCurrency(progress.expectedByNow)} — a meta
                dividida pelos dias do mês, multiplicada pelos dias já vividos.
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          Esperado até hoje{' '}
          <span className="tabular text-foreground">{formatCurrency(progress.expectedByNow)}</span>
          {' · '}
          Projeção do mês{' '}
          <span className="tabular text-foreground">{formatCurrency(progress.projected)}</span>
          {' · '}
          {onTrack ? 'no ritmo da meta' : 'abaixo do ritmo'}
        </p>
      </CardContent>
    </Card>
  );
}
