import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

interface SettingsLinkCardProps {
  href: string;
  icon: LucideIcon;
  title: string;
  description: string;
  /** Short status line rendered on the right, e.g. "Conectada". */
  meta?: string;
  className?: string;
}

export function SettingsLinkCard({
  href,
  icon: Icon,
  title,
  description,
  meta,
  className,
}: SettingsLinkCardProps) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex items-center gap-4 rounded-xl border bg-card p-5 shadow-xs transition-colors hover:border-primary/30 hover:bg-secondary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
        className,
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-base font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
      </span>
      {meta ? (
        <span className="hidden text-xs text-muted-foreground sm:block">{meta}</span>
      ) : null}
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </Link>
  );
}
