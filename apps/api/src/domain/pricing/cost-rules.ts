import { round2, type PaymentMethodKind } from './profit';

/**
 * Costs that apply to every sale of something, without being typed into each
 * variant's `costPrice`.
 *
 * `costPrice` is one opaque number per variation: it cannot say "shirt = 18 of
 * fabric + 7 of print + 2 of packaging", and it has no notion of a category, so
 * packaging going up means reopening three hundred rows by hand.
 *
 * Resolution copies `resolveFeeRule` in `profit.ts`, which already works and
 * which the operator already understands — with one difference that the store's
 * real data forced. Categories OVERLAP: a shirt is both "Camisetas" and
 * "Brancas". So "most specific wins" cannot be the whole rule, or packaging and
 * printing would compete instead of adding.
 *
 * The rule is therefore per NAME:
 *
 *   different names  -> different costs, they ADD
 *   same name        -> the same cost declared at two levels, narrowest WINS
 *
 * Pure functions: no Prisma, no Nest, no I/O.
 */

export type CostRuleScope = 'STORE' | 'CATEGORY' | 'PRODUCT' | 'VARIANT';
export type CostRuleBasis = 'PER_UNIT' | 'PERCENT_OF_PRICE';

export interface CostRule {
  id: string;
  /** The cost this rule describes. Also the key that decides what replaces what. */
  label: string;
  scope: CostRuleScope;
  categoryName: string | null;
  productId: string | null;
  variantId: string | null;
  basis: CostRuleBasis;
  /** Reais per unit for PER_UNIT; percent of the unit price for PERCENT_OF_PRICE. */
  value: number;
  startsOn: Date | null;
  endsOn: Date | null;
  priority: number;
  isActive: boolean;
  /**
   * Meios de pagamento em que este custo existe. VAZIO significa "sempre" — o
   * caso comum não pode exigir preenchimento.
   */
  paymentMethods: PaymentMethodKind[];
  /** Canais em que este custo existe. Vazio significa "sempre". */
  channels: OrderChannel[];
}

/** Onde e como a venda aconteceu, quando isso é conhecido. */
export interface SaleContext {
  paymentMethod: PaymentMethodKind | null;
  channel: OrderChannel | null;
}

/** Os canais que o núcleo conhece. Espelha o enum do Prisma. */
export type OrderChannel =
  | 'ONLINE_STORE'
  | 'INSTAGRAM'
  | 'WHATSAPP'
  | 'IN_PERSON'
  | 'MARKETPLACE'
  | 'OTHER';

/** What is being sold, as far as rule matching is concerned. */
export interface RuleTarget {
  categories: string[];
  productId: string | null;
  variantId: string | null;
}

export interface RuleCostLine {
  label: string;
  amount: number;
}

export interface RuleCosts {
  total: number;
  /** One line per rule, so the screen can say what "estampa" cost this month. */
  lines: RuleCostLine[];
}

/** Narrower beats broader. Same shape as `resolveFeeRule`'s specificity score. */
const SPECIFICITY: Record<CostRuleScope, number> = {
  STORE: 0,
  CATEGORY: 1,
  PRODUCT: 2,
  VARIANT: 3,
};

/**
 * The rules in force for this unit on this date — at most one per label.
 */
export function resolveCostRules(
  rules: readonly CostRule[],
  target: RuleTarget,
  on: Date,
  sale?: SaleContext,
): CostRule[] {
  const matches = rules.filter(
    (rule) => rule.isActive && applies(rule, target, on) && matchesSale(rule, sale),
  );

  const winnerByLabel = new Map<string, CostRule>();
  for (const rule of matches) {
    const current = winnerByLabel.get(rule.label);
    if (!current || beats(rule, current)) winnerByLabel.set(rule.label, rule);
  }

  return [...winnerByLabel.values()];
}

/** What those rules cost for `quantity` units sold at `unitPrice`. */
export function computeRuleCosts(
  rules: readonly CostRule[],
  unitPrice: number,
  quantity: number,
): RuleCosts {
  const lines = rules.map((rule) => ({
    label: rule.label,
    amount:
      rule.basis === 'PER_UNIT'
        ? round2(rule.value * quantity)
        : round2((unitPrice * rule.value * quantity) / 100),
  }));

  return {
    total: round2(lines.reduce((sum, line) => sum + line.amount, 0)),
    lines,
  };
}

function applies(rule: CostRule, target: RuleTarget, on: Date): boolean {
  if (rule.startsOn && on < startOfDay(rule.startsOn)) return false;
  // `endsOn` is inclusive: a rule ending on the 30th still applies on the 30th.
  if (rule.endsOn && on > endOfDay(rule.endsOn)) return false;

  switch (rule.scope) {
    case 'STORE':
      return true;
    case 'CATEGORY':
      return rule.categoryName !== null && target.categories.includes(rule.categoryName);
    case 'PRODUCT':
      return rule.productId !== null && rule.productId === target.productId;
    case 'VARIANT':
      return rule.variantId !== null && rule.variantId === target.variantId;
  }
}

/**
 * Se este custo existe nesta venda.
 *
 * Uma regra sem condição vale sempre. Uma regra COM condição só vale quando a
 * venda diz o que ela exige — sem contexto (a tela de simulação, um pedido
 * sincronizado que não reporta canal) ela fica de fora. O contrário seria
 * cobrar um custo de Pix numa venda no cartão só porque ninguém informou o
 * meio de pagamento.
 */
function matchesSale(rule: CostRule, sale?: SaleContext): boolean {
  const conditioned = rule.paymentMethods.length > 0 || rule.channels.length > 0;
  if (!conditioned) return true;
  if (!sale) return false;

  if (rule.paymentMethods.length > 0) {
    if (!sale.paymentMethod) return false;
    if (!rule.paymentMethods.includes(sale.paymentMethod)) return false;
  }

  if (rule.channels.length > 0) {
    if (!sale.channel) return false;
    if (!rule.channels.includes(sale.channel)) return false;
  }

  return true;
}

function beats(candidate: CostRule, current: CostRule): boolean {
  const bySpecificity = SPECIFICITY[candidate.scope] - SPECIFICITY[current.scope];
  if (bySpecificity !== 0) return bySpecificity > 0;
  // Two categories can both match the same product — a mug is "Canecas" AND
  // "Coloridas" — so a tie inside one scope is real and priority settles it.
  return candidate.priority > current.priority;
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function endOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCHours(23, 59, 59, 999);
  return copy;
}
