import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type OrderStatus,
  type PaymentStatus,
} from './entities';
import {
  EXCLUDED_ORDER_STATUSES,
  METRIC_DEFINITIONS,
  REVENUE_PAYMENT_STATUSES,
  isRevenueOrder,
  percentChange,
  previousPeriod,
} from './metrics';

/**
 * This file is the definition of money for the whole product. Every number on
 * the dashboard — revenue, AOV, units, new customers — is filtered by
 * `isRevenueOrder`, and analytics re-expresses it as a SQL filter. Pinning the
 * full status matrix here means a change to the rule cannot pass unnoticed.
 */
describe('isRevenueOrder', () => {
  const COUNTABLE: Array<[OrderStatus, PaymentStatus]> = [
    ['OPEN', 'PAID'],
    ['OPEN', 'PARTIALLY_PAID'],
    ['CLOSED', 'PAID'],
    ['CLOSED', 'PARTIALLY_PAID'],
  ];

  const key = (status: OrderStatus, paymentStatus: PaymentStatus): string =>
    `${status}/${paymentStatus}`;

  it('counts exactly four of the twenty-seven combinations', () => {
    const counted: string[] = [];
    for (const status of ORDER_STATUSES) {
      for (const paymentStatus of PAYMENT_STATUSES) {
        if (isRevenueOrder({ status, paymentStatus })) {
          counted.push(key(status, paymentStatus));
        }
      }
    }

    expect(counted.sort()).toEqual(
      COUNTABLE.map(([status, payment]) => key(status, payment)).sort(),
    );
  });

  it.each(COUNTABLE)('counts %s / %s', (status, paymentStatus) => {
    expect(isRevenueOrder({ status, paymentStatus })).toBe(true);
  });

  it('never counts a cancelled order, however it was paid', () => {
    for (const paymentStatus of PAYMENT_STATUSES) {
      expect(isRevenueOrder({ status: 'CANCELLED', paymentStatus })).toBe(false);
    }
  });

  it.each<PaymentStatus>([
    'PENDING',
    'AUTHORIZED',
    'PARTIALLY_REFUNDED',
    'REFUNDED',
    'VOIDED',
    'ABANDONED',
    'UNKNOWN',
  ])('does not count an uncollected payment status: %s', (paymentStatus) => {
    expect(isRevenueOrder({ status: 'OPEN', paymentStatus })).toBe(false);
    expect(isRevenueOrder({ status: 'CLOSED', paymentStatus })).toBe(false);
  });

  it('treats AUTHORIZED as not yet collected — authorised is not captured', () => {
    expect(isRevenueOrder({ status: 'CLOSED', paymentStatus: 'AUTHORIZED' })).toBe(false);
  });

  it('treats PARTIALLY_REFUNDED as no longer collectable revenue', () => {
    expect(isRevenueOrder({ status: 'CLOSED', paymentStatus: 'PARTIALLY_REFUNDED' })).toBe(
      false,
    );
  });

  it('is driven by the exported constants, not by a second copy of the rule', () => {
    expect([...REVENUE_PAYMENT_STATUSES]).toEqual(['PAID', 'PARTIALLY_PAID']);
    expect([...EXCLUDED_ORDER_STATUSES]).toEqual(['CANCELLED']);
  });
});

describe('percentChange', () => {
  it('reports a plain increase', () => {
    expect(percentChange(150, 100)).toBe(50);
  });

  it('reports a decrease as a negative number', () => {
    expect(percentChange(50, 100)).toBe(-50);
  });

  it('is 0 when nothing moved', () => {
    expect(percentChange(100, 100)).toBe(0);
  });

  it('is null when there is no baseline to compare against', () => {
    // Growing from zero is not "infinite percent"; the UI must render a dash.
    expect(percentChange(1200, 0)).toBeNull();
    expect(percentChange(0.01, 0)).toBeNull();
  });

  it('is 0 — not null — when both periods are empty', () => {
    expect(percentChange(0, 0)).toBe(0);
  });

  it('handles a drop to zero', () => {
    expect(percentChange(0, 400)).toBe(-100);
  });

  it('handles a negative baseline without pretending it grew', () => {
    expect(percentChange(-50, -100)).toBe(-50);
  });

  it('keeps fractional precision', () => {
    expect(percentChange(101, 100)).toBeCloseTo(1, 10);
    expect(percentChange(1, 3)).toBeCloseTo(-66.6666666, 5);
  });
});

describe('previousPeriod', () => {
  const start = new Date('2026-08-09T03:00:00.000Z');
  const end = new Date('2026-09-08T03:00:00.000Z');

  it('produces a window of exactly the same length', () => {
    const previous = previousPeriod(start, end);
    expect(previous.end.getTime() - previous.start.getTime()).toBe(
      end.getTime() - start.getTime(),
    );
  });

  it('ends exactly where the current window starts, with no gap and no overlap', () => {
    const previous = previousPeriod(start, end);
    expect(previous.end.toISOString()).toBe(start.toISOString());
    expect(previous.start.toISOString()).toBe('2026-07-10T03:00:00.000Z');
  });

  it('does not mutate the dates it was given', () => {
    const startCopy = new Date(start.getTime());
    const endCopy = new Date(end.getTime());
    previousPeriod(startCopy, endCopy);
    expect(startCopy.toISOString()).toBe(start.toISOString());
    expect(endCopy.toISOString()).toBe(end.toISOString());
  });

  it('is stable when chained — three windows tile the timeline', () => {
    const first = previousPeriod(start, end);
    const second = previousPeriod(first.start, first.end);
    expect(second.end.toISOString()).toBe(first.start.toISOString());
    expect(second.end.getTime() - second.start.getTime()).toBe(
      end.getTime() - start.getTime(),
    );
  });

  it('handles a zero-length window without going backwards', () => {
    const previous = previousPeriod(start, start);
    expect(previous.start.toISOString()).toBe(start.toISOString());
    expect(previous.end.toISOString()).toBe(start.toISOString());
  });
});

describe('METRIC_DEFINITIONS', () => {
  it('documents every metric the dashboard shows, in Portuguese', () => {
    expect(Object.keys(METRIC_DEFINITIONS).sort()).toEqual([
      'averageOrderValue',
      'newCustomers',
      'orders',
      'returningCustomers',
      'revenue',
      'unitsSold',
    ]);

    for (const definition of Object.values(METRIC_DEFINITIONS)) {
      expect(definition.length).toBeGreaterThan(20);
    }
  });
});
