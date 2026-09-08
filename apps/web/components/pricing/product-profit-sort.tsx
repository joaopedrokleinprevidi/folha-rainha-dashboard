'use client';

import { useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpDown } from 'lucide-react';

import {
  DEFAULT_PRODUCT_PROFIT_SORT,
  PRODUCT_PROFIT_SORTS,
  PRODUCT_PROFIT_SORT_LABELS,
  type ProductProfitSort,
} from '@/components/pricing/pricing-options';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

/**
 * Sorting happens on the server — the API orders the whole result set, not the
 * page in front of us — so the control does nothing but write `sort` into the
 * URL and let the Server Component refetch.
 */
export function ProductProfitSort({ value }: { value: ProductProfitSort }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  function onChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === DEFAULT_PRODUCT_PROFIT_SORT) params.delete('sort');
    else params.set('sort', next);
    // A new ordering makes the current page number meaningless.
    params.delete('page');
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        size="sm"
        className={cn('w-[11rem] transition-opacity', pending && 'opacity-60')}
        aria-label="Ordenar produtos"
      >
        <ArrowUpDown aria-hidden />
        <SelectValue className="min-w-0 truncate" />
      </SelectTrigger>
      <SelectContent align="end">
        {PRODUCT_PROFIT_SORTS.map((option) => (
          <SelectItem key={option} value={option}>
            {PRODUCT_PROFIT_SORT_LABELS[option]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
