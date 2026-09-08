import {
  affectsResult,
  cashInMonth,
  monthKey,
  monthsBetween,
  recognizedInMonth,
  shiftMonth,
  type RecognizableExpense,
} from './expenses';

function expense(overrides: Partial<RecognizableExpense> = {}): RecognizableExpense {
  return {
    amount: 300,
    category: 'FERRAMENTAS',
    recurrence: 'ONE_OFF',
    competenceMonth: '2026-09',
    startsOn: null,
    endsOn: null,
    recognitionMonths: 1,
    paidOn: '2026-09',
    ...overrides,
  };
}

describe('affectsResult', () => {
  /**
   * The two that do not reduce the month are already counted as CMV when the
   * piece sells. This is a property of the CATEGORY and never a per-row choice:
   * asking the operator would be asking them to make a bookkeeping call they
   * have no way to get right, and getting it wrong counts the same money twice.
   */
  it('excludes goods bought for resale and the freight paid to receive them', () => {
    expect(affectsResult('COMPRA_MERCADORIA')).toBe(false);
    expect(affectsResult('FRETE_COMPRA')).toBe(false);
  });

  it('includes everything else, freight to the customer included', () => {
    for (const category of [
      'PESSOAS',
      'FERRAMENTAS',
      'INSUMOS',
      'MARKETING',
      'EQUIPAMENTO',
      'IMPOSTOS',
      'FRETE_ENVIO',
      'OUTROS',
    ] as const) {
      expect(affectsResult(category)).toBe(true);
    }
  });
});

describe('recognizedInMonth — a one-off spend', () => {
  it('lands entirely in its own month by default', () => {
    expect(recognizedInMonth(expense(), '2026-09')).toBe(300);
    expect(recognizedInMonth(expense(), '2026-08')).toBe(0);
    expect(recognizedInMonth(expense(), '2026-10')).toBe(0);
  });

  it('never reduces the result when the category says it must not', () => {
    const stock = expense({ category: 'COMPRA_MERCADORIA', amount: 2000 });

    expect(recognizedInMonth(stock, '2026-09')).toBe(0);
  });
});

describe('recognizedInMonth — a spend spread over months', () => {
  /**
   * The press bought in twelve instalments and the same press paid in one Pix
   * must cost the month the same thing. That is the whole reason recognition is
   * a separate axis from how the money leaves.
   */
  it('divides evenly across the months it was told to cover', () => {
    const press = expense({ amount: 3600, recognitionMonths: 12 });

    expect(recognizedInMonth(press, '2026-09')).toBe(300);
    expect(recognizedInMonth(press, '2027-08')).toBe(300);
  });

  it('stops the month after the last one', () => {
    const press = expense({ amount: 3600, recognitionMonths: 12 });

    expect(recognizedInMonth(press, '2026-08')).toBe(0);
    expect(recognizedInMonth(press, '2027-09')).toBe(0);
  });

  /**
   * A remainder that does not divide has to go somewhere, and the somewhere
   * must be deterministic — otherwise twelve months of a R$ 100 spend add up to
   * R$ 99,96 and the operator finds four cents nobody can explain.
   */
  it('puts the leftover cents on the last month, so the parts sum to the whole', () => {
    const odd = expense({ amount: 100, recognitionMonths: 3 });
    const months = ['2026-09', '2026-10', '2026-11'];

    const parts = months.map((month) => recognizedInMonth(odd, month));

    expect(parts).toEqual([33.33, 33.33, 33.34]);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBeCloseTo(100, 10);
  });
});

describe('recognizedInMonth — a monthly subscription', () => {
  const plan = expense({
    recurrence: 'MONTHLY',
    amount: 149,
    competenceMonth: null,
    startsOn: '2026-01',
    endsOn: null,
    paidOn: null,
  });

  it('applies to every month from the start onwards while it is open', () => {
    expect(recognizedInMonth(plan, '2026-01')).toBe(149);
    expect(recognizedInMonth(plan, '2026-09')).toBe(149);
    expect(recognizedInMonth(plan, '2030-12')).toBe(149);
  });

  it('does not reach back before it started', () => {
    expect(recognizedInMonth(plan, '2025-12')).toBe(0);
  });

  /**
   * Raising a subscription closes the old row and opens a new one. That is what
   * keeps a month that already closed showing the number it closed with —
   * editing the value in place would rewrite the past.
   */
  it('stops after the month it was closed in, so history keeps its number', () => {
    const closed = { ...plan, endsOn: '2026-09' };

    expect(recognizedInMonth(closed, '2026-09')).toBe(149);
    expect(recognizedInMonth(closed, '2026-10')).toBe(0);
  });
});

describe('cashInMonth — what actually left the account', () => {
  it('follows the payment date, not the month the spend belongs to', () => {
    // Bought in September, the card bill lands in October.
    const late = expense({ competenceMonth: '2026-09', paidOn: '2026-10' });

    expect(cashInMonth(late, '2026-09')).toBe(0);
    expect(cashInMonth(late, '2026-10')).toBe(300);
  });

  it('counts goods bought for resale, which the result deliberately ignores', () => {
    const stock = expense({ category: 'COMPRA_MERCADORIA', amount: 2000 });

    expect(recognizedInMonth(stock, '2026-09')).toBe(0);
    expect(cashInMonth(stock, '2026-09')).toBe(2000);
  });

  it('counts nothing while the spend has not been paid', () => {
    expect(cashInMonth(expense({ paidOn: null }), '2026-09')).toBe(0);
  });

  /** A recurring charge leaves the account in each month it is active. */
  it('follows the window for a monthly charge', () => {
    const plan = expense({
      recurrence: 'MONTHLY',
      amount: 149,
      competenceMonth: null,
      startsOn: '2026-01',
      endsOn: '2026-09',
      paidOn: null,
    });

    expect(cashInMonth(plan, '2026-05')).toBe(149);
    expect(cashInMonth(plan, '2026-10')).toBe(0);
  });

  it('never spreads: the money leaves whole even when the result divides it', () => {
    const press = expense({ amount: 3600, recognitionMonths: 12 });

    expect(cashInMonth(press, '2026-09')).toBe(3600);
    expect(recognizedInMonth(press, '2026-09')).toBe(300);
  });
});

describe('month helpers', () => {
  it('reads a date as the month it falls in', () => {
    expect(monthKey(new Date('2026-09-08T00:00:00Z'))).toBe('2026-09');
  });

  it('walks across a year boundary in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-09', 0)).toBe('2026-09');
  });

  it('counts the distance between two months', () => {
    expect(monthsBetween('2026-09', '2026-09')).toBe(0);
    expect(monthsBetween('2026-09', '2027-08')).toBe(11);
    expect(monthsBetween('2026-09', '2026-08')).toBe(-1);
  });
});
