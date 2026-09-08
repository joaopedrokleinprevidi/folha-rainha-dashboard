'use client';

import { Repeat, Timer } from 'lucide-react';

import {
  LAPSED_MIN_ORDERS_OPTIONS,
  LAPSED_THRESHOLD_OPTIONS,
  dayLabel,
} from '@/components/operations/operations-options';
import { UrlSelect } from '@/components/operations/url-select';

const THRESHOLD_OPTIONS = LAPSED_THRESHOLD_OPTIONS.map((days) => ({
  value: String(days),
  label: dayLabel(days),
}));

const MIN_ORDERS_OPTIONS = LAPSED_MIN_ORDERS_OPTIONS.map((count) => ({
  value: String(count),
  label: count === 1 ? '1 pedido ou mais' : `${count} pedidos ou mais`,
}));

interface LapsedControlsProps {
  thresholdDays: number;
  minOrders: number;
}

/**
 * Two dials: how long the silence has to be, and how much of a customer the
 * person has to have been. The second one is what keeps the list worth working
 * — someone who bought once and left is a stranger, not a lapsed customer.
 */
export function LapsedControls({ thresholdDays, minOrders }: LapsedControlsProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <UrlSelect
        param="thresholdDays"
        value={String(thresholdDays)}
        options={THRESHOLD_OPTIONS}
        caption="Sem comprar há"
        icon={<Timer aria-hidden />}
        triggerClassName="w-[7.5rem]"
      />
      <UrlSelect
        param="minOrders"
        value={String(minOrders)}
        options={MIN_ORDERS_OPTIONS}
        caption="Histórico"
        icon={<Repeat aria-hidden />}
        triggerClassName="w-[11rem]"
      />
    </div>
  );
}
