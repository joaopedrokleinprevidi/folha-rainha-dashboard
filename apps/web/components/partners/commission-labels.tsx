import type { VariantProps } from 'class-variance-authority';

import { Badge, type badgeVariants } from '@/components/ui/badge';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CommissionBasis, CommissionStatus, CouponType } from '@/types/api';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

/**
 * How the commission vocabulary is spelled, in one place.
 *
 * Filters, tables, dialogs and the payout sheet all read from here, so a
 * "pendente" never becomes an "em aberto" one screen later. This lives beside
 * the partner screens rather than in shared/status-badge because none of these
 * enums comes from a storefront — they are ours.
 */
export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  PENDING: 'Pendente',
  APPROVED: 'Aprovada',
  PAID: 'Paga',
  CANCELLED: 'Cancelada',
};

const COMMISSION_STATUS_VARIANTS: Record<CommissionStatus, BadgeVariant> = {
  PENDING: 'warning',
  APPROVED: 'secondary',
  PAID: 'success',
  CANCELLED: 'outline',
};

export function CommissionStatusBadge({
  status,
  className,
}: {
  status: CommissionStatus;
  className?: string;
}) {
  return (
    <Badge variant={COMMISSION_STATUS_VARIANTS[status]} className={cn(className)}>
      {COMMISSION_STATUS_LABELS[status]}
    </Badge>
  );
}

/** Short enough for a table cell. */
export const COMMISSION_BASIS_LABELS: Record<CommissionBasis, string> = {
  COUPON_DISCOUNT: 'Sobre o desconto',
  ITEMS_SUBTOTAL: 'Sobre o subtotal',
  ORDER_NET_REVENUE: 'Sobre a receita líquida',
};

/**
 * The one line that has to be right: choosing the wrong base changes what the
 * influencer actually receives, and the three numbers are far apart on the same
 * pedido.
 */
export const COMMISSION_BASIS_HINTS: Record<CommissionBasis, string> = {
  COUPON_DISCOUNT:
    'Paga um percentual do desconto que o cupom deu — a menor base, usada quando a comissão acompanha o tamanho do incentivo.',
  ITEMS_SUBTOTAL:
    'Paga um percentual do valor dos produtos, antes de desconto e frete — a base mais comum para influenciador.',
  ORDER_NET_REVENUE:
    'Paga um percentual do que o pedido rendeu de fato: produtos menos descontos, sem frete.',
};

export const COMMISSION_BASES: CommissionBasis[] = [
  'COUPON_DISCOUNT',
  'ITEMS_SUBTOTAL',
  'ORDER_NET_REVENUE',
];

export const COUPON_TYPE_LABELS: Record<CouponType, string> = {
  PERCENTAGE: 'Percentual',
  ABSOLUTE: 'Valor fixo',
  SHIPPING: 'Frete',
  UNKNOWN: 'Outro',
};

/** "10%", "R$ 20,00" or "Frete grátis" — the coupon as the customer sees it. */
export function formatCouponValue(type: CouponType, value: number): string {
  if (type === 'PERCENTAGE') {
    return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  }
  if (type === 'SHIPPING') return 'Frete grátis';
  return formatCurrency(value);
}

/** A commission rate: "10%" or "—" when the coupon still pays nothing. */
export function formatRate(percent: number | null): string {
  if (percent === null) return '—';
  return `${percent.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

const MONTHS = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

/**
 * "2026-09" as "setembro de 2026". The bucket is a plain YYYY-MM string, so it
 * is read as UTC noon: any timezone shift still lands inside the same month.
 */
export function formatPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number);
  if (!year || !month) return period;
  const label = MONTHS.format(new Date(Date.UTC(year, month - 1, 15, 12)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}
