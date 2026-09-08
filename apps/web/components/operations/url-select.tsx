'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface UrlSelectOption {
  value: string;
  label: string;
}

interface UrlSelectProps {
  /** The search param this control owns. */
  param: string;
  /** Currently applied value, already normalised by the page. */
  value: string;
  options: UrlSelectOption[];
  /**
   * The value that means "no filter": selecting it removes the param instead
   * of writing it, so the default window never clutters the URL.
   */
  clearValue?: string;
  /** Visible caption, also the accessible name of the trigger. */
  caption: string;
  icon?: React.ReactNode;
  className?: string;
  triggerClassName?: string;
}

/**
 * One filter, one search param.
 *
 * Every operational screen is a Server Component that reads the URL, so a
 * control's whole job is to write the URL and let the page re-render. The
 * navigation runs inside a transition, which keeps the current table on screen
 * (dimmed) while the next one is fetched instead of flashing the skeleton.
 *
 * The caption sits in a plain <span>, not a <label>: the trigger is a
 * <button>, and a label wrapping one forwards its click into a second toggle
 * that closes the menu the moment it opens.
 */
export function UrlSelect({
  param,
  value,
  options,
  clearValue,
  caption,
  icon,
  className,
  triggerClassName,
}: UrlSelectProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  function onValueChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (clearValue !== undefined && next === clearValue) {
      params.delete(param);
    } else {
      params.set(param, next);
    }
    // Changing what the list contains makes the current page number meaningless.
    params.delete('page');
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2 transition-opacity',
        pending && 'opacity-60',
        className,
      )}
      aria-busy={pending}
    >
      <span className="shrink-0 text-xs text-muted-foreground">{caption}</span>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger
          size="sm"
          className={cn('min-w-0 flex-1', triggerClassName)}
          aria-label={caption}
        >
          {icon}
          <SelectValue className="min-w-0 truncate" />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
