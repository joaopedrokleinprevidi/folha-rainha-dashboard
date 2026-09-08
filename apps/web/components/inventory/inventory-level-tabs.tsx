'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatNumber } from '@/lib/format';
import type { StockLevel } from '@/types/api';

const ALL_VALUE = 'all';

const TABS: Array<{ value: StockLevel | typeof ALL_VALUE; label: string }> = [
  { value: ALL_VALUE, label: 'Todos' },
  { value: 'OUT_OF_STOCK', label: 'Sem estoque' },
  { value: 'LOW_STOCK', label: 'Estoque baixo' },
  { value: 'IN_STOCK', label: 'Em estoque' },
];

interface InventoryLevelTabsProps {
  level: StockLevel | undefined;
  counts: Partial<Record<StockLevel, number>>;
}

/** The segmented control that owns `level` in the URL. */
export function InventoryLevelTabs({ level, counts }: InventoryLevelTabsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const onValueChange = React.useCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === ALL_VALUE) {
        params.delete('level');
      } else {
        params.set('level', value);
      }
      params.delete('page');
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return (
    <Tabs value={level ?? ALL_VALUE} onValueChange={onValueChange} className="w-full sm:w-auto">
      <TabsList className="w-full sm:w-auto">
        {TABS.map((tab) => {
          const count = tab.value === ALL_VALUE ? undefined : counts[tab.value as StockLevel];

          return (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
              {count === undefined ? null : (
                <span className="tabular text-xs text-muted-foreground">
                  {formatNumber(count)}
                </span>
              )}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
