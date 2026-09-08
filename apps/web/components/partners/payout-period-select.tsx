'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarRange } from 'lucide-react';

import { formatPeriod } from '@/components/partners/commission-labels';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/**
 * Which month the payout sheet is showing. The options are built on the server
 * so the list is identical on both renders, and the choice goes into the URL —
 * "a folha de setembro" is then a link the owner can send to the accountant.
 */
export function PayoutPeriodSelect({
  periods,
  value,
}: {
  /** "AAAA-MM", newest first. Always contains `value`. */
  periods: string[];
  value: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function onChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('period', next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-52 print:hidden" aria-label="Mês do pagamento">
        <CalendarRange className="size-4" aria-hidden />
        <SelectValue className="min-w-0">
          <span className="truncate">{formatPeriod(value)}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {periods.map((period) => (
          <SelectItem key={period} value={period}>
            {formatPeriod(period)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
