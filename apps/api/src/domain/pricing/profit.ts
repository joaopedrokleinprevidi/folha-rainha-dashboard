/**
 * The profit engine.
 *
 * Pure functions over plain numbers: no Prisma, no platform, no I/O. That is
 * what lets the same engine serve Nuvemshop today and Shopify later, and what
 * makes every number here unit-testable.
 *
 * THE MODEL, stated plainly because the store owner is going to trust it:
 *
 *   receita bruta      = subtotal dos itens, antes de qualquer desconto
 *   descontos          = tudo que saiu do preço (cupom + gateway + promoções)
 *   receita líquida    = receita bruta - descontos        [+ frete, se a loja lucra nele]
 *   CMV                = Σ (quantidade × custo da variação)
 *   taxa de pagamento  = regra do adquirente aplicada sobre o total pago
 *   comissões          = o que os parceiros ganharam nesse pedido
 *   custos por regra   = embalagem, estampa, royalty — declarados uma vez por
 *                        categoria ou produto, nunca embutidos no CMV
 *   lucro líquido      = receita líquida - CMV - taxa - comissões - custos por regra
 *
 * Two distinctions that are easy to get wrong and matter a lot:
 *
 * 1. The "5% off on Pix" is a DISCOUNT the store chose to give. It already sits
 *    inside `discount`, so it must never be counted again as a fee.
 * 2. The processor's cut is a FEE. No storefront API exposes it, so it comes
 *    from the store's own PaymentFeeRule table.
 *
 * Shipping is pass-through by default: the customer pays it, the carrier takes
 * it, and it is neither revenue nor cost. A store that actually profits (or
 * loses) on freight flips `shippingIsPassThrough` and it enters both sides.
 */

export type PaymentMethodKind =
  | 'PIX'
  | 'CREDIT_CARD'
  | 'DEBIT_CARD'
  | 'BOLETO'
  | 'WALLET'
  | 'BANK_TRANSFER'
  | 'CASH'
  | 'OTHER';

export const PAYMENT_METHOD_KINDS: readonly PaymentMethodKind[] = [
  'PIX',
  'CREDIT_CARD',
  'DEBIT_CARD',
  'BOLETO',
  'WALLET',
  'BANK_TRANSFER',
  'CASH',
  'OTHER',
] as const;

/** How completely we know the cost of what was sold. */
export type CostCoverage = 'COMPLETE' | 'PARTIAL' | 'MISSING';

export interface OrderFinancials {
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
}

export interface FeeRule {
  id: string;
  gateway: string | null;
  method: PaymentMethodKind;
  cardBrand: string | null;
  installmentsMin: number | null;
  installmentsMax: number | null;
  percentFee: number;
  fixedFee: number;
  priority: number;
  isActive: boolean;
}

export interface PaymentContext {
  gateway: string | null;
  method: PaymentMethodKind;
  cardBrand: string | null;
  installments: number | null;
}

export interface ProfitInput {
  order: OrderFinancials;
  /** Sum of quantity x unit cost. Null when NO sold item has a known cost. */
  cogs: number | null;
  /** Units whose variant has a cost, and total units — drives `costCoverage`. */
  itemsWithCost: number;
  itemsTotal: number;
  paymentFee: number;
  commissions: number;
  /**
   * Net effect of the order's manual adjustments: costs and extra fees add up
   * positive (they reduce profit), recovered income subtracts. Use
   * `netAdjustments()` to build it so the sign convention stays in one place.
   */
  adjustments: number;
  /**
   * Costs that came from a CostRule — packaging, printing, a royalty. Real
   * money that was never typed into the variant's `costPrice`, and which the
   * operator declared once per category or product instead of three hundred
   * times by hand. Optional so every existing caller keeps working.
   */
  ruleCosts?: number;
  shippingIsPassThrough: boolean;
}

export interface ProfitBreakdown {
  grossRevenue: number;
  discounts: number;
  netRevenue: number;
  cogs: number;
  paymentFee: number;
  commissions: number;
  /** Positive means the adjustments cost money; negative means they added. */
  adjustments: number;
  /** Costs from cost rules, kept as their own line and never folded into CMV. */
  ruleCosts: number;
  netProfit: number;
  /** netProfit / netRevenue, in percent. Null when there is no revenue. */
  marginPercent: number | null;
  /** Gross margin before fees and commissions. */
  grossMarginPercent: number | null;
  costCoverage: CostCoverage;
}

export type AdjustmentKind =
  | 'EXTRA_COST'
  | 'EXTRA_FEE'
  | 'EXTRA_DISCOUNT'
  | 'EXTRA_INCOME';

/**
 * Collapses an order's adjustments into one signed number.
 *
 * Amounts are always stored positive; the kind is what decides direction. Doing
 * that conversion here — rather than at each call site — is what keeps a
 * mis-signed reimbursement from quietly inflating the profit figure.
 */
export function netAdjustments(
  entries: readonly { kind: AdjustmentKind; amount: number }[],
): number {
  return round2(
    entries.reduce(
      (acc, entry) => acc + (entry.kind === 'EXTRA_INCOME' ? -entry.amount : entry.amount),
      0,
    ),
  );
}

/** Money is compared and stored in cents to keep the arithmetic exact. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Picks the fee rule that applies to a payment.
 *
 * Most specific wins: an explicit gateway, card brand or installment range each
 * beats a null (catch-all) on the same field. `priority` is the operator's
 * manual override and outranks specificity.
 */
export function resolveFeeRule(
  rules: readonly FeeRule[],
  payment: PaymentContext,
): FeeRule | null {
  const matches = rules.filter((rule) => {
    if (!rule.isActive) return false;
    if (rule.method !== payment.method) return false;

    if (rule.gateway !== null && rule.gateway !== payment.gateway) return false;

    if (rule.cardBrand !== null) {
      const brand = payment.cardBrand?.toLowerCase() ?? null;
      if (brand === null || rule.cardBrand.toLowerCase() !== brand) return false;
    }

    // An installment bound only excludes when the order actually says how many
    // instalments it used; an unknown count falls back to the broader rule.
    if (rule.installmentsMin !== null || rule.installmentsMax !== null) {
      const count = payment.installments;
      if (count === null) return false;
      if (rule.installmentsMin !== null && count < rule.installmentsMin) return false;
      if (rule.installmentsMax !== null && count > rule.installmentsMax) return false;
    }

    return true;
  });

  if (matches.length === 0) return null;

  const specificity = (rule: FeeRule): number =>
    (rule.gateway !== null ? 1 : 0) +
    (rule.cardBrand !== null ? 1 : 0) +
    (rule.installmentsMin !== null || rule.installmentsMax !== null ? 1 : 0);

  return matches.reduce((best, rule) => {
    if (rule.priority !== best.priority) return rule.priority > best.priority ? rule : best;
    return specificity(rule) > specificity(best) ? rule : best;
  });
}

/** Fee is charged on what the customer actually paid, not on merchandise. */
export function computeFee(rule: FeeRule | null, amountPaid: number): number {
  if (!rule) return 0;
  return round2((amountPaid * rule.percentFee) / 100 + rule.fixedFee);
}

export function resolveCostCoverage(itemsWithCost: number, itemsTotal: number): CostCoverage {
  if (itemsTotal === 0 || itemsWithCost === 0) return 'MISSING';
  return itemsWithCost === itemsTotal ? 'COMPLETE' : 'PARTIAL';
}

export function computeProfit(input: ProfitInput): ProfitBreakdown {
  const { order, shippingIsPassThrough } = input;

  const grossRevenue = round2(order.subtotal);
  const discounts = round2(order.discount);
  const freight = shippingIsPassThrough ? 0 : round2(order.shipping);
  const netRevenue = round2(grossRevenue - discounts + freight);

  const cogs = round2(input.cogs ?? 0);
  const paymentFee = round2(input.paymentFee);
  const commissions = round2(input.commissions);
  const adjustments = round2(input.adjustments);
  // Its own line, never folded into the CMV: "estampa me custou R$ 340 esse
  // mês" is the question cost rules exist to answer, and a number hidden inside
  // the CMV answers nothing.
  const ruleCosts = round2(input.ruleCosts ?? 0);

  const netProfit = round2(
    netRevenue - cogs - paymentFee - commissions - adjustments - ruleCosts,
  );
  const grossProfit = round2(netRevenue - cogs);

  return {
    grossRevenue,
    discounts,
    netRevenue,
    cogs,
    paymentFee,
    commissions,
    adjustments,
    ruleCosts,
    netProfit,
    marginPercent: netRevenue === 0 ? null : round2((netProfit / netRevenue) * 100),
    grossMarginPercent: netRevenue === 0 ? null : round2((grossProfit / netRevenue) * 100),
    costCoverage: resolveCostCoverage(input.itemsWithCost, input.itemsTotal),
  };
}

/** Adds breakdowns up without recomputing margins from stale parts. */
export function sumProfit(breakdowns: readonly ProfitBreakdown[]): ProfitBreakdown {
  const total = breakdowns.reduce(
    (acc, item) => ({
      grossRevenue: acc.grossRevenue + item.grossRevenue,
      discounts: acc.discounts + item.discounts,
      netRevenue: acc.netRevenue + item.netRevenue,
      cogs: acc.cogs + item.cogs,
      paymentFee: acc.paymentFee + item.paymentFee,
      commissions: acc.commissions + item.commissions,
      adjustments: acc.adjustments + item.adjustments,
      ruleCosts: acc.ruleCosts + item.ruleCosts,
      netProfit: acc.netProfit + item.netProfit,
    }),
    {
      grossRevenue: 0,
      discounts: 0,
      netRevenue: 0,
      cogs: 0,
      paymentFee: 0,
      commissions: 0,
      adjustments: 0,
      ruleCosts: 0,
      netProfit: 0,
    },
  );

  const netRevenue = round2(total.netRevenue);
  const netProfit = round2(total.netProfit);
  const grossProfit = round2(netRevenue - total.cogs);

  // The weakest link decides: one order with unknown costs makes the whole
  // aggregate partial, because the profit shown is understated.
  const coverages = breakdowns.map((b) => b.costCoverage);
  const costCoverage: CostCoverage = coverages.every((c) => c === 'COMPLETE')
    ? 'COMPLETE'
    : coverages.every((c) => c === 'MISSING')
      ? 'MISSING'
      : 'PARTIAL';

  return {
    grossRevenue: round2(total.grossRevenue),
    discounts: round2(total.discounts),
    netRevenue,
    cogs: round2(total.cogs),
    paymentFee: round2(total.paymentFee),
    commissions: round2(total.commissions),
    adjustments: round2(total.adjustments),
    ruleCosts: round2(total.ruleCosts),
    netProfit,
    marginPercent: netRevenue === 0 ? null : round2((netProfit / netRevenue) * 100),
    grossMarginPercent: netRevenue === 0 ? null : round2((grossProfit / netRevenue) * 100),
    costCoverage: breakdowns.length === 0 ? 'MISSING' : costCoverage,
  };
}

// --- Commissions -----------------------------------------------------------

export type CommissionBasis = 'COUPON_DISCOUNT' | 'ITEMS_SUBTOTAL' | 'ORDER_NET_REVENUE';

export interface CommissionInput {
  basis: CommissionBasis;
  ratePercent: number;
  subtotal: number;
  discount: number;
  couponDiscount: number;
}

export function resolveCommissionBase(input: CommissionInput): number {
  switch (input.basis) {
    case 'COUPON_DISCOUNT':
      return round2(input.couponDiscount);
    case 'ITEMS_SUBTOTAL':
      return round2(input.subtotal);
    case 'ORDER_NET_REVENUE':
      return round2(input.subtotal - input.discount);
    default:
      return 0;
  }
}

export function computeCommission(input: CommissionInput): {
  basisAmount: number;
  amount: number;
} {
  const basisAmount = resolveCommissionBase(input);
  return {
    basisAmount,
    amount: round2(Math.max(0, (basisAmount * input.ratePercent) / 100)),
  };
}

export const PRICING_DEFINITIONS = {
  grossRevenue: 'Soma do subtotal dos itens dos pedidos válidos, antes de descontos.',
  discounts: 'Tudo que saiu do preço: cupons, desconto do meio de pagamento e promoções.',
  netRevenue:
    'Receita bruta menos descontos. O frete não entra, por ser repasse à transportadora (configurável).',
  cogs: 'Custo da mercadoria vendida: quantidade × custo cadastrado em cada variação.',
  paymentFee:
    'Taxa do adquirente, calculada pelas regras cadastradas. Nenhuma plataforma expõe esse valor.',
  commissions: 'Comissões de parceiros geradas pelos cupons usados nos pedidos do período.',
  adjustments:
    'Custos e receitas lançados manualmente em pedidos específicos — o gasto inesperado que a plataforma não registra.',
  netProfit:
    'Receita líquida − CMV − custos por regra − taxa de pagamento − comissões − ajustes.',
  marginPercent: 'Lucro líquido dividido pela receita líquida.',
} as const;
