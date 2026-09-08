'use client';

import { Hourglass } from 'lucide-react';

import {
  DEAD_STOCK_THRESHOLD_OPTIONS,
  STORE_DEFAULT_VALUE,
  dayLabel,
} from '@/components/operations/operations-options';
import { UrlSelect } from '@/components/operations/url-select';

interface DeadStockControlsProps {
  /** Absent means "whatever the store has configured". */
  thresholdDays: number | undefined;
  /**
   * The store's own setting, known only while no override is in the URL — the
   * API echoes the applied threshold, not both. Null just drops the number
   * from the label rather than printing a wrong one.
   */
  storeThresholdDays: number | null;
}

/**
 * How long a variation has to sit still before it counts as parked. Absent from
 * the URL means the store's own `deadStockDays`, which is why the first option
 * clears the param instead of writing a number that would then stop following
 * the setting.
 */
export function DeadStockControls({ thresholdDays, storeThresholdDays }: DeadStockControlsProps) {
  const options = [
    {
      value: STORE_DEFAULT_VALUE,
      label:
        storeThresholdDays === null
          ? 'Padrão da loja'
          : `Padrão da loja (${dayLabel(storeThresholdDays)})`,
    },
    ...DEAD_STOCK_THRESHOLD_OPTIONS.map((days) => ({
      value: String(days),
      label: dayLabel(days),
    })),
  ];

  return (
    <UrlSelect
      param="thresholdDays"
      value={thresholdDays === undefined ? STORE_DEFAULT_VALUE : String(thresholdDays)}
      options={options}
      clearValue={STORE_DEFAULT_VALUE}
      caption="Sem vender há"
      icon={<Hourglass aria-hidden />}
      triggerClassName="w-[13rem]"
    />
  );
}
