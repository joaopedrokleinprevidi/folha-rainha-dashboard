'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpDown } from 'lucide-react';

import {
  CUSTOMER_SORT_LABELS,
  CUSTOMER_SORTS,
  DEFAULT_CUSTOMER_SORT,
} from '@/components/customers/customer-filter-options';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Writes `sort` into the URL; the Server Component does the rest. */
export function CustomerSortSelect() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sort = searchParams.get('sort') ?? DEFAULT_CUSTOMER_SORT;

  function onChange(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === DEFAULT_CUSTOMER_SORT) {
      params.delete('sort');
    } else {
      params.set('sort', value);
    }
    // Reordering the list makes the current page number meaningless.
    params.delete('page');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <Select value={sort} onValueChange={onChange}>
      <SelectTrigger size="sm" className="w-[11rem]" aria-label="Ordenar clientes">
        <ArrowUpDown className="size-4" aria-hidden />
        <SelectValue className="min-w-0 truncate" />
      </SelectTrigger>
      <SelectContent>
        {CUSTOMER_SORTS.map((value) => (
          <SelectItem key={value} value={value}>
            {CUSTOMER_SORT_LABELS[value]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
