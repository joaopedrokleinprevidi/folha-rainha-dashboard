import {
  computeCommission,
  computeFee,
  computeProfit,
  netAdjustments,
  resolveCommissionBase,
  resolveCostCoverage,
  resolveFeeRule,
  round2,
  sumProfit,
} from './profit';
import type {
  CommissionInput,
  FeeRule,
  PaymentContext,
  ProfitBreakdown,
  ProfitInput,
} from './profit';

/**
 * The money code.
 *
 * Every number the store owner reads on the dashboard comes out of this file,
 * so the tests below are written as statements about the business rather than
 * about the implementation: what shipping does to revenue, which acquirer rule
 * wins, which direction an adjustment pushes profit, and what the engine does
 * when it does not know a cost.
 */

// --- Fixtures --------------------------------------------------------------

function profitInput(overrides: Partial<ProfitInput> = {}): ProfitInput {
  return {
    order: { subtotal: 500, discount: 50, shipping: 30, tax: 0, total: 480 },
    cogs: 200,
    itemsWithCost: 4,
    itemsTotal: 4,
    paymentFee: 20.16,
    commissions: 15,
    adjustments: 12.5,
    shippingIsPassThrough: true,
    ...overrides,
  };
}

function feeRule(overrides: Partial<FeeRule> = {}): FeeRule {
  return {
    id: 'rule',
    gateway: null,
    method: 'CREDIT_CARD',
    cardBrand: null,
    installmentsMin: null,
    installmentsMax: null,
    percentFee: 0,
    fixedFee: 0,
    priority: 0,
    isActive: true,
    ...overrides,
  };
}

function payment(overrides: Partial<PaymentContext> = {}): PaymentContext {
  return {
    gateway: 'pagseguro',
    method: 'CREDIT_CARD',
    cardBrand: 'visa',
    installments: 3,
    ...overrides,
  };
}

function commissionInput(overrides: Partial<CommissionInput> = {}): CommissionInput {
  return {
    basis: 'COUPON_DISCOUNT',
    ratePercent: 20,
    subtotal: 259.7,
    discount: 20,
    couponDiscount: 30,
    ...overrides,
  };
}

// --- round2 ----------------------------------------------------------------

describe('round2', () => {
  it('kills the float noise of 0.1 + 0.2', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });

  it('rounds 1.005 up, which a naive Math.round would not', () => {
    // 1.005 is stored as 1.00499..., so Math.round(1.005 * 100) / 100 gives 1.
    // The epsilon nudge is the whole reason this helper exists.
    expect(Math.round(1.005 * 100) / 100).toBe(1);
    expect(round2(1.005)).toBe(1.01);
  });

  it('leaves an already-exact value alone', () => {
    expect(round2(19.9)).toBe(19.9);
    expect(round2(0)).toBe(0);
    expect(round2(-42)).toBe(-42);
  });
});

// --- computeProfit ---------------------------------------------------------

describe('computeProfit', () => {
  it('runs the whole chain, adjustments included', () => {
    // 500 - 50 = 450 net revenue; 450 - 200 - 20.16 - 15 - 12.5 = 202.34.
    expect(computeProfit(profitInput())).toEqual({
      grossRevenue: 500,
      discounts: 50,
      netRevenue: 450,
      cogs: 200,
      paymentFee: 20.16,
      commissions: 15,
      adjustments: 12.5,
      ruleCosts: 0,
      netProfit: 202.34,
      marginPercent: 44.96,
      grossMarginPercent: 55.56,
      costCoverage: 'COMPLETE',
    });
  });

  it('subtracts a positive adjustment and adds back a negative one', () => {
    const withCost = computeProfit(profitInput({ adjustments: 12.5 }));
    const withoutAdjustments = computeProfit(profitInput({ adjustments: 0 }));
    const withIncome = computeProfit(profitInput({ adjustments: -12.5 }));

    expect(withoutAdjustments.netProfit - withCost.netProfit).toBe(12.5);
    expect(round2(withIncome.netProfit - withoutAdjustments.netProfit)).toBe(12.5);
    expect(withIncome.adjustments).toBe(-12.5);
  });

  it('takes netAdjustments straight in, without restating the sign convention', () => {
    const adjustments = netAdjustments([
      { kind: 'EXTRA_COST', amount: 30 },
      { kind: 'EXTRA_INCOME', amount: 10 },
    ]);

    const breakdown = computeProfit(profitInput({ adjustments }));
    expect(breakdown.adjustments).toBe(20);
    expect(breakdown.netProfit).toBe(round2(450 - 200 - 20.16 - 15 - 20));
  });

  describe('shipping', () => {
    it('ignores freight when the store only passes it through', () => {
      const breakdown = computeProfit(profitInput({ shippingIsPassThrough: true }));
      expect(breakdown.netRevenue).toBe(450);
      expect(breakdown.netProfit).toBe(202.34);
    });

    it('counts freight as revenue when the store profits on it', () => {
      const breakdown = computeProfit(profitInput({ shippingIsPassThrough: false }));
      expect(breakdown.netRevenue).toBe(480);
      expect(breakdown.netProfit).toBe(232.34);
      expect(breakdown.marginPercent).toBe(48.4);
      expect(breakdown.grossMarginPercent).toBe(58.33);
    });
  });

  describe('no revenue', () => {
    it('reports a null margin instead of dividing by zero', () => {
      const breakdown = computeProfit(
        profitInput({
          order: { subtotal: 0, discount: 0, shipping: 0, tax: 0, total: 0 },
          cogs: null,
          itemsWithCost: 0,
          itemsTotal: 0,
          paymentFee: 0,
          commissions: 0,
          adjustments: 0,
        }),
      );

      expect(breakdown.netRevenue).toBe(0);
      expect(breakdown.marginPercent).toBeNull();
      expect(breakdown.grossMarginPercent).toBeNull();
      expect(breakdown.netProfit).toBe(0);
      expect(breakdown.costCoverage).toBe('MISSING');
    });

    it('still reports the loss when a fully discounted order cost money', () => {
      const breakdown = computeProfit(
        profitInput({
          order: { subtotal: 100, discount: 100, shipping: 0, tax: 0, total: 0 },
          cogs: 40,
          paymentFee: 0,
          commissions: 0,
          adjustments: 0,
        }),
      );

      expect(breakdown.netRevenue).toBe(0);
      expect(breakdown.netProfit).toBe(-40);
      expect(breakdown.marginPercent).toBeNull();
    });
  });

  it('reports a negative profit and a negative margin on a loss-making order', () => {
    const breakdown = computeProfit(
      profitInput({
        order: { subtotal: 100, discount: 0, shipping: 0, tax: 0, total: 100 },
        cogs: 90,
        itemsWithCost: 1,
        itemsTotal: 1,
        paymentFee: 5,
        commissions: 10,
        adjustments: 20,
      }),
    );

    expect(breakdown.netRevenue).toBe(100);
    expect(breakdown.netProfit).toBe(-25);
    expect(breakdown.marginPercent).toBe(-25);
    // The merchandise itself was fine; fees and commissions are what sank it.
    expect(breakdown.grossMarginPercent).toBe(10);
  });

  it('treats an unknown CMV as zero but says so through costCoverage', () => {
    const breakdown = computeProfit(
      profitInput({ cogs: null, itemsWithCost: 0, itemsTotal: 3 }),
    );

    expect(breakdown.cogs).toBe(0);
    expect(breakdown.costCoverage).toBe('MISSING');
  });

  it('flags a partially costed order', () => {
    expect(
      computeProfit(profitInput({ itemsWithCost: 2, itemsTotal: 5 })).costCoverage,
    ).toBe('PARTIAL');
  });
});

// --- resolveFeeRule --------------------------------------------------------

describe('resolveFeeRule', () => {
  it('returns null when nothing matches the method', () => {
    const rules = [feeRule({ id: 'pix', method: 'PIX' })];
    expect(resolveFeeRule(rules, payment({ method: 'BOLETO' }))).toBeNull();
    expect(resolveFeeRule([], payment())).toBeNull();
  });

  it('ignores an inactive rule even when it is the only match', () => {
    expect(resolveFeeRule([feeRule({ id: 'off', isActive: false })], payment())).toBeNull();
  });

  it('ignores an inactive rule that would otherwise have won on specificity', () => {
    const rules = [
      feeRule({ id: 'catch-all' }),
      feeRule({ id: 'pagseguro', gateway: 'pagseguro', isActive: false }),
    ];
    expect(resolveFeeRule(rules, payment())?.id).toBe('catch-all');
  });

  describe('gateway', () => {
    const rules = [
      feeRule({ id: 'catch-all' }),
      feeRule({ id: 'pagseguro', gateway: 'pagseguro' }),
    ];

    it('prefers the gateway-specific rule over the catch-all', () => {
      expect(resolveFeeRule(rules, payment({ gateway: 'pagseguro' }))?.id).toBe(
        'pagseguro',
      );
    });

    it('falls back to the catch-all for a different gateway', () => {
      expect(resolveFeeRule(rules, payment({ gateway: 'mercadopago' }))?.id).toBe(
        'catch-all',
      );
    });

    it('does not apply a gateway rule to an order with no gateway', () => {
      expect(
        resolveFeeRule([feeRule({ id: 'pagseguro', gateway: 'pagseguro' })], {
          ...payment(),
          gateway: null,
        }),
      ).toBeNull();
    });
  });

  describe('card brand', () => {
    const rules = [feeRule({ id: 'catch-all' }), feeRule({ id: 'visa', cardBrand: 'Visa' })];

    it('matches the brand regardless of case on either side', () => {
      // The rule says "Visa"; the order says whatever the acquirer sent.
      expect(resolveFeeRule(rules, payment({ cardBrand: 'VISA' }))?.id).toBe('visa');
      expect(resolveFeeRule(rules, payment({ cardBrand: 'visa' }))?.id).toBe('visa');
      expect(resolveFeeRule(rules, payment({ cardBrand: 'ViSa' }))?.id).toBe('visa');
    });

    it('prefers the branded rule over the catch-all, and only for that brand', () => {
      expect(resolveFeeRule(rules, payment({ cardBrand: 'Visa' }))?.id).toBe('visa');
      expect(resolveFeeRule(rules, payment({ cardBrand: 'elo' }))?.id).toBe('catch-all');
    });

    it('skips the branded rule when the order does not say which card was used', () => {
      expect(resolveFeeRule(rules, payment({ cardBrand: null }))?.id).toBe('catch-all');
    });
  });

  describe('installments', () => {
    const rules = [
      feeRule({ id: 'catch-all' }),
      feeRule({ id: '1-6', installmentsMin: 1, installmentsMax: 6 }),
      feeRule({ id: '7-12', installmentsMin: 7, installmentsMax: 12 }),
    ];

    it('includes both ends of a range', () => {
      expect(resolveFeeRule(rules, payment({ installments: 1 }))?.id).toBe('1-6');
      expect(resolveFeeRule(rules, payment({ installments: 6 }))?.id).toBe('1-6');
      expect(resolveFeeRule(rules, payment({ installments: 7 }))?.id).toBe('7-12');
      expect(resolveFeeRule(rules, payment({ installments: 12 }))?.id).toBe('7-12');
    });

    it('falls back to the catch-all past the last band', () => {
      expect(resolveFeeRule(rules, payment({ installments: 13 }))?.id).toBe('catch-all');
    });

    it('falls back to the catch-all when the count is unknown', () => {
      // A null count must not be read as "1": an 18x sale priced as a single
      // instalment would understate the acquirer fee.
      expect(resolveFeeRule(rules, payment({ installments: null }))?.id).toBe('catch-all');
    });

    it('honours an open-ended band', () => {
      const openEnded = [
        feeRule({ id: 'catch-all' }),
        feeRule({ id: '7+', installmentsMin: 7, installmentsMax: null }),
      ];
      expect(resolveFeeRule(openEnded, payment({ installments: 99 }))?.id).toBe('7+');
      expect(resolveFeeRule(openEnded, payment({ installments: 6 }))?.id).toBe('catch-all');
      expect(resolveFeeRule(openEnded, payment({ installments: null }))?.id).toBe(
        'catch-all',
      );
    });
  });

  it('lets priority beat specificity', () => {
    const rules = [
      feeRule({ id: 'manual-override', priority: 10 }),
      feeRule({
        id: 'very-specific',
        gateway: 'pagseguro',
        cardBrand: 'visa',
        installmentsMin: 1,
        installmentsMax: 6,
        priority: 0,
      }),
    ];
    expect(resolveFeeRule(rules, payment())?.id).toBe('manual-override');
  });

  it('falls back to specificity only when priorities tie', () => {
    const rules = [
      feeRule({ id: 'catch-all', priority: 5 }),
      feeRule({ id: 'gateway', gateway: 'pagseguro', priority: 5 }),
      feeRule({
        id: 'gateway+brand',
        gateway: 'pagseguro',
        cardBrand: 'visa',
        priority: 5,
      }),
    ];
    expect(resolveFeeRule(rules, payment())?.id).toBe('gateway+brand');
  });
});

// --- computeFee ------------------------------------------------------------

describe('computeFee', () => {
  it('charges the percentage plus the fixed cents', () => {
    expect(computeFee(feeRule({ percentFee: 3.99, fixedFee: 0.39 }), 480)).toBe(19.54);
  });

  it('charges only the percentage when there is no fixed part', () => {
    expect(computeFee(feeRule({ percentFee: 1.99, fixedFee: 0 }), 100)).toBe(1.99);
  });

  it('charges only the fixed part when there is no percentage', () => {
    expect(computeFee(feeRule({ percentFee: 0, fixedFee: 2.5 }), 1000)).toBe(2.5);
  });

  it('costs nothing when no rule matched', () => {
    // An unpriced method shows up as zero, never as a guessed average.
    expect(computeFee(null, 480)).toBe(0);
  });

  it('still charges the fixed part on a zero-value order', () => {
    expect(computeFee(feeRule({ percentFee: 3.99, fixedFee: 0.39 }), 0)).toBe(0.39);
  });

  it('rounds to the cent', () => {
    expect(computeFee(feeRule({ percentFee: 4.99, fixedFee: 0 }), 79.9)).toBe(3.99);
  });
});

// --- netAdjustments --------------------------------------------------------

describe('netAdjustments', () => {
  it('is zero for an order with no adjustments', () => {
    expect(netAdjustments([])).toBe(0);
  });

  it('adds costs and fees, which reduce profit', () => {
    expect(
      netAdjustments([
        { kind: 'EXTRA_COST', amount: 25 },
        { kind: 'EXTRA_FEE', amount: 12.5 },
      ]),
    ).toBe(37.5);
  });

  it('adds an extra discount, which also came out of the margin', () => {
    expect(netAdjustments([{ kind: 'EXTRA_DISCOUNT', amount: 15 }])).toBe(15);
  });

  it('subtracts recovered income', () => {
    expect(netAdjustments([{ kind: 'EXTRA_INCOME', amount: 40 }])).toBe(-40);
  });

  it('nets a mixed list into one signed number', () => {
    expect(
      netAdjustments([
        { kind: 'EXTRA_COST', amount: 25 },
        { kind: 'EXTRA_FEE', amount: 10 },
        { kind: 'EXTRA_INCOME', amount: 40 },
      ]),
    ).toBe(-5);
  });

  it('rounds the total to the cent', () => {
    expect(
      netAdjustments([
        { kind: 'EXTRA_COST', amount: 0.1 },
        { kind: 'EXTRA_COST', amount: 0.2 },
      ]),
    ).toBe(0.3);
  });
});

// --- resolveCostCoverage ---------------------------------------------------

describe('resolveCostCoverage', () => {
  it('is COMPLETE when every unit has a cost', () => {
    expect(resolveCostCoverage(4, 4)).toBe('COMPLETE');
    expect(resolveCostCoverage(1, 1)).toBe('COMPLETE');
  });

  it('is PARTIAL when only some units have a cost', () => {
    expect(resolveCostCoverage(1, 4)).toBe('PARTIAL');
    expect(resolveCostCoverage(3, 4)).toBe('PARTIAL');
  });

  it('is MISSING when no unit has a cost', () => {
    expect(resolveCostCoverage(0, 4)).toBe('MISSING');
  });

  it('is MISSING for an order with no items at all', () => {
    expect(resolveCostCoverage(0, 0)).toBe('MISSING');
  });
});

// --- costs that come from a rule -------------------------------------------

describe('computeProfit — costs that come from a rule', () => {
  /**
   * Packaging, printing, a royalty: real money, and none of it typed into the
   * variant's `costPrice`. It gets its OWN line rather than being folded into
   * CMV, because "estampa me custou R$ 340 esse mês" is the question the rules
   * exist to answer — invisible inside the CMV they answer nothing.
   */
  it('subtracts them and reports them as their own line', () => {
    const breakdown = computeProfit(profitInput({ ruleCosts: 42.5 }));

    expect(breakdown.ruleCosts).toBe(42.5);
    expect(breakdown.netProfit).toBe(
      round2(computeProfit(profitInput()).netProfit - 42.5),
    );
  });

  it('never folds them into the CMV', () => {
    const breakdown = computeProfit(profitInput({ cogs: 200, ruleCosts: 42.5 }));

    expect(breakdown.cogs).toBe(200);
  });

  it('costs nothing when no rule applies', () => {
    expect(computeProfit(profitInput()).ruleCosts).toBe(0);
  });
});

// --- sumProfit -------------------------------------------------------------

describe('sumProfit', () => {
  const complete = computeProfit({
    order: { subtotal: 200, discount: 0, shipping: 0, tax: 0, total: 200 },
    cogs: 80,
    itemsWithCost: 2,
    itemsTotal: 2,
    paymentFee: 5,
    commissions: 0,
    adjustments: 0,
    shippingIsPassThrough: true,
  });

  const uncosted = computeProfit({
    order: { subtotal: 100, discount: 10, shipping: 0, tax: 0, total: 90 },
    cogs: null,
    itemsWithCost: 0,
    itemsTotal: 1,
    paymentFee: 2,
    commissions: 3,
    adjustments: 5,
    shippingIsPassThrough: true,
  });

  it('adds every line and recomputes the margins from the totals', () => {
    expect(sumProfit([complete, uncosted])).toEqual({
      grossRevenue: 300,
      discounts: 10,
      netRevenue: 290,
      cogs: 80,
      paymentFee: 7,
      commissions: 3,
      adjustments: 5,
      ruleCosts: 0,
      netProfit: 195,
      marginPercent: 67.24,
      grossMarginPercent: 72.41,
      costCoverage: 'PARTIAL',
    });
  });

  it('does not average the margins of its parts', () => {
    // 57.5% and 88.89% would average to 73.19%; the honest figure is 67.24%.
    expect(complete.marginPercent).toBe(57.5);
    expect(uncosted.marginPercent).toBe(88.89);
    expect(sumProfit([complete, uncosted]).marginPercent).toBe(67.24);
  });

  it('keeps COMPLETE only when every order is complete', () => {
    expect(sumProfit([complete, complete]).costCoverage).toBe('COMPLETE');
  });

  it('degrades a mixed set to PARTIAL', () => {
    expect(sumProfit([complete, uncosted]).costCoverage).toBe('PARTIAL');
    expect(sumProfit([uncosted, complete]).costCoverage).toBe('PARTIAL');
  });

  it('stays MISSING when nothing in the set has a known cost', () => {
    expect(sumProfit([uncosted, uncosted]).costCoverage).toBe('MISSING');
  });

  it('degrades to PARTIAL when a single order is already partial', () => {
    const partial: ProfitBreakdown = { ...complete, costCoverage: 'PARTIAL' };
    expect(sumProfit([complete, partial]).costCoverage).toBe('PARTIAL');
  });

  it('returns an empty period as zeroes with no margin', () => {
    expect(sumProfit([])).toEqual({
      grossRevenue: 0,
      discounts: 0,
      netRevenue: 0,
      cogs: 0,
      paymentFee: 0,
      commissions: 0,
      adjustments: 0,
      ruleCosts: 0,
      netProfit: 0,
      marginPercent: null,
      grossMarginPercent: null,
      costCoverage: 'MISSING',
    });
  });

  it('sums the cents without float drift', () => {
    const cents = computeProfit({
      order: { subtotal: 0.1, discount: 0, shipping: 0, tax: 0, total: 0.1 },
      cogs: 0,
      itemsWithCost: 1,
      itemsTotal: 1,
      paymentFee: 0,
      commissions: 0,
      adjustments: 0,
      shippingIsPassThrough: true,
    });
    const more: ProfitBreakdown = {
      ...cents,
      grossRevenue: 0.2,
      netRevenue: 0.2,
      netProfit: 0.2,
    };

    expect(sumProfit([cents, more]).netRevenue).toBe(0.3);
    expect(sumProfit([cents, more]).netProfit).toBe(0.3);
  });
});

// --- Commissions -----------------------------------------------------------

describe('resolveCommissionBase', () => {
  it('pays on what the coupon took off, for COUPON_DISCOUNT', () => {
    expect(resolveCommissionBase(commissionInput({ basis: 'COUPON_DISCOUNT' }))).toBe(30);
  });

  it('pays on the items subtotal, before any discount, for ITEMS_SUBTOTAL', () => {
    expect(resolveCommissionBase(commissionInput({ basis: 'ITEMS_SUBTOTAL' }))).toBe(
      259.7,
    );
  });

  it('pays on subtotal minus discount for ORDER_NET_REVENUE', () => {
    expect(resolveCommissionBase(commissionInput({ basis: 'ORDER_NET_REVENUE' }))).toBe(
      239.7,
    );
  });

  it('can go negative when the discount exceeds the merchandise', () => {
    expect(
      resolveCommissionBase(
        commissionInput({ basis: 'ORDER_NET_REVENUE', subtotal: 100, discount: 150 }),
      ),
    ).toBe(-50);
  });
});

describe('computeCommission', () => {
  it('pays a share of the coupon discount', () => {
    expect(
      computeCommission(
        commissionInput({
          basis: 'COUPON_DISCOUNT',
          couponDiscount: 30,
          ratePercent: 20,
        }),
      ),
    ).toEqual({ basisAmount: 30, amount: 6 });
  });

  it('pays a share of the items subtotal', () => {
    expect(
      computeCommission(commissionInput({ basis: 'ITEMS_SUBTOTAL', ratePercent: 10 })),
    ).toEqual({ basisAmount: 259.7, amount: 25.97 });
  });

  it('pays a share of the order net revenue, rounded to the cent', () => {
    expect(
      computeCommission(
        commissionInput({ basis: 'ORDER_NET_REVENUE', ratePercent: 12.5 }),
      ),
    ).toEqual({ basisAmount: 239.7, amount: 29.96 });
  });

  it('never pays a negative commission', () => {
    // A partner does not owe the store money because an order went negative.
    expect(
      computeCommission(
        commissionInput({
          basis: 'ORDER_NET_REVENUE',
          subtotal: 100,
          discount: 150,
          ratePercent: 10,
        }),
      ),
    ).toEqual({ basisAmount: -50, amount: 0 });
  });

  it('pays nothing at a zero rate', () => {
    expect(computeCommission(commissionInput({ ratePercent: 0 })).amount).toBe(0);
  });

  it('pays nothing on a zero base', () => {
    expect(
      computeCommission(commissionInput({ basis: 'COUPON_DISCOUNT', couponDiscount: 0 })),
    ).toEqual({ basisAmount: 0, amount: 0 });
  });
});
