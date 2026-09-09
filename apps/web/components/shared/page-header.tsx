import type { ReactNode } from 'react';

import { ScreenGuide } from '@/components/shared/screen-guide';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Rendered on the right — page actions, filters, export buttons. */
  children?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, children, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        'mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8',
        className,
      )}
    >
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-2xl leading-tight text-foreground sm:text-[28px]">
            {title}
          </h1>
          {/* Derives itself from the route, so a screen gets its guide without
              anyone remembering to wire one — and renders nothing when the
              route has no text yet. */}
          <ScreenGuide />
        </div>
        {description ? (
          <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">{children}</div>
      ) : null}
    </div>
  );
}
