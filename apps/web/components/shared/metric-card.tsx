'use client';

import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Info, Minus } from 'lucide-react';

import { Card, CardAction, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';

interface MetricCardProps {
  label: string;
  /** Already formatted — use formatCurrency / formatNumber from '@/lib/format'. */
  value: ReactNode;
  /** Percentage change vs. the previous period. Null renders no pill. */
  change?: number | null;
  /** The metric formula, surfaced on hover. */
  hint?: string;
  /** A rendered icon element, e.g. `icon={<Wallet />}`. */
  icon?: ReactNode;
  footnote?: string;
  loading?: boolean;
  className?: string;
}

export function MetricCard({
  label,
  value,
  change,
  hint,
  icon,
  footnote,
  loading = false,
  className,
}: MetricCardProps) {
  return (
    <Card className={cn('gap-4 py-5', className)}>
      <CardHeader className="px-5">
        <CardDescription className="flex items-center gap-1.5 text-xs font-medium tracking-wide uppercase">
          {label}
          {hint ? (
            <Tooltip>
              <TooltipTrigger
                type="button"
                className="rounded-full text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                aria-label={`Como ${label} é calculado`}
              >
                <Info className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent className="normal-case">{hint}</TooltipContent>
            </Tooltip>
          ) : null}
        </CardDescription>
        {icon ? (
          <CardAction>
            <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-muted-foreground [&_svg]:size-4">
              {icon}
            </span>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="px-5">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-4 w-20" />
          </div>
        ) : (
          <>
            <div className="tabular font-display text-3xl leading-none text-foreground">
              {value}
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              {change === null || change === undefined ? null : <ChangePill value={change} />}
              {footnote ? (
                <span className="text-xs text-muted-foreground">{footnote}</span>
              ) : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ChangePill({ value }: { value: number }) {
  const positive = value > 0;
  const negative = value < 0;
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;

  return (
    <span
      className={cn(
        'tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        positive && 'bg-success/12 text-success',
        negative && 'bg-destructive/12 text-destructive',
        !positive && !negative && 'bg-muted text-muted-foreground',
      )}
    >
      <Icon className="size-3" aria-hidden />
      {formatPercent(value)}
    </span>
  );
}
