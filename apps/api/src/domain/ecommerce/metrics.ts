import { OrderStatus, PaymentStatus } from './entities';

/**
 * How money is counted. This file is the single source of truth for it, and
 * the definitions below are surfaced verbatim in the dashboard UI so the store
 * owner can see exactly what each number means.
 *
 * The rule is deliberately conservative: we only count money that the platform
 * says was actually collected. An order that is merely authorised has not been
 * captured yet, and a cancelled or refunded order is not revenue.
 */

/** Payment states that count as collected revenue. */
export const REVENUE_PAYMENT_STATUSES: readonly PaymentStatus[] = [
  'PAID',
  'PARTIALLY_PAID',
] as const;

/** Order states excluded from every commercial metric. */
export const EXCLUDED_ORDER_STATUSES: readonly OrderStatus[] = ['CANCELLED'] as const;

/**
 * A "valid order" for metrics: not cancelled, and paid (fully or partially).
 *
 * Note the deliberate simplification: for a partially paid or partially
 * refunded order we count the order total, because the platform does not give
 * us a reliable captured-amount field. This is documented in the UI rather
 * than hidden.
 */
export function isRevenueOrder(order: {
  status: OrderStatus;
  paymentStatus: PaymentStatus;
}): boolean {
  if (EXCLUDED_ORDER_STATUSES.includes(order.status)) return false;
  return REVENUE_PAYMENT_STATUSES.includes(order.paymentStatus);
}

export const METRIC_DEFINITIONS = {
  revenue:
    'Soma do total dos pedidos pagos (ou parcialmente pagos) e não cancelados, pela data do pedido.',
  orders: 'Quantidade de pedidos pagos (ou parcialmente pagos) e não cancelados.',
  averageOrderValue: 'Faturamento dividido pela quantidade de pedidos válidos.',
  unitsSold: 'Soma das quantidades de todos os itens dos pedidos válidos.',
  newCustomers: 'Clientes cujo primeiro pedido válido caiu dentro do período.',
  returningCustomers: 'Clientes com pedido no período que já haviam comprado antes.',
} as const;

/** Percentage change vs. the previous period. Null when there is no baseline. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

/**
 * The immediately preceding window of the same length, so "last 30 days" is
 * compared against the 30 days before it.
 */
export function previousPeriod(start: Date, end: Date): { start: Date; end: Date } {
  const span = end.getTime() - start.getTime();
  return {
    start: new Date(start.getTime() - span),
    end: new Date(start.getTime()),
  };
}
