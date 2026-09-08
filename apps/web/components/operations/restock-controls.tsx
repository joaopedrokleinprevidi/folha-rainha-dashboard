'use client';

import { CalendarRange, ShieldCheck } from 'lucide-react';

import {
  RESTOCK_COVER_OPTIONS,
  RESTOCK_LOOKBACK_OPTIONS,
  dayLabel,
} from '@/components/operations/operations-options';
import { UrlSelect } from '@/components/operations/url-select';

const LOOKBACK_OPTIONS = RESTOCK_LOOKBACK_OPTIONS.map((days) => ({
  value: String(days),
  label: dayLabel(days),
}));

const COVER_OPTIONS = RESTOCK_COVER_OPTIONS.map((days) => ({
  value: String(days),
  label: dayLabel(days),
}));

interface RestockControlsProps {
  lookbackDays: number;
  coverDays: number;
}

/**
 * The two numbers the whole screen turns on: how far back demand is measured,
 * and how far forward the purchase should carry the shelf.
 */
export function RestockControls({ lookbackDays, coverDays }: RestockControlsProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <UrlSelect
        param="lookbackDays"
        value={String(lookbackDays)}
        options={LOOKBACK_OPTIONS}
        caption="Janela"
        icon={<CalendarRange aria-hidden />}
        triggerClassName="w-[7.5rem]"
      />
      <UrlSelect
        param="coverDays"
        value={String(coverDays)}
        options={COVER_OPTIONS}
        caption="Cobertura"
        icon={<ShieldCheck aria-hidden />}
        triggerClassName="w-[7.5rem]"
      />
    </div>
  );
}
