import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';

interface MoneyProps {
  value: number | null | undefined;
  className?: string;
}

/** Money always renders with tabular figures so columns line up as values change. */
export function Money({ value, className }: MoneyProps) {
  return <span className={cn('tabular', className)}>{formatCurrency(value)}</span>;
}
