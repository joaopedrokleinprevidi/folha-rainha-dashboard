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
import { PRODUCT_STATUS_LABELS, STOCK_LEVEL_LABELS } from '@/components/shared/status-badge';
import type { ProductStatus, StockLevel } from '@/types/api';

import {
  ALL_VALUE,
  DEFAULT_PRODUCT_SORT,
  PRODUCT_SORTS,
  PRODUCT_SORT_LABELS,
  PRODUCT_STATUS_VALUES,
  STOCK_LEVEL_VALUES,
  type ProductSort,
} from './product-filter-options';

interface ProductFiltersProps {
  status: ProductStatus | undefined;
  stock: StockLevel | undefined;
  sort: ProductSort;
}

/** The three selects that own `status`, `stock` and `sort` in the URL. */
export function ProductFilters({ status, stock, sort }: ProductFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const setParam = React.useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
      // Any change to the result set sends the reader back to page one.
      params.delete('page');
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={status ?? ALL_VALUE}
        onValueChange={(value) => setParam('status', value === ALL_VALUE ? null : value)}
      >
        <SelectTrigger size="sm" className="w-[9.5rem]" aria-label="Filtrar por status">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_VALUE}>Todos os status</SelectItem>
          {PRODUCT_STATUS_VALUES.map((value) => (
            <SelectItem key={value} value={value}>
              {PRODUCT_STATUS_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={stock ?? ALL_VALUE}
        onValueChange={(value) => setParam('stock', value === ALL_VALUE ? null : value)}
      >
        <SelectTrigger size="sm" className="w-[10.5rem]" aria-label="Filtrar por estoque">
          <SelectValue placeholder="Estoque" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_VALUE}>Todo o estoque</SelectItem>
          {STOCK_LEVEL_VALUES.map((value) => (
            <SelectItem key={value} value={value}>
              {STOCK_LEVEL_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={sort}
        onValueChange={(value) =>
          setParam('sort', value === DEFAULT_PRODUCT_SORT ? null : value)
        }
      >
        <SelectTrigger size="sm" className="w-[12rem]" aria-label="Ordenar produtos">
          <SelectValue placeholder="Ordenar" />
        </SelectTrigger>
        <SelectContent>
          {PRODUCT_SORTS.map((value) => (
            <SelectItem key={value} value={value}>
              {PRODUCT_SORT_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
