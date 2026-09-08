import { round2 } from '../pricing/profit';

/**
 * The month's result, and how much of the owner's own money is still inside.
 *
 * The profit engine answers "did this SALE make money". These two answer the
 * questions a beginner actually asks — did the MONTH make money, and how much
 * of what I put in have I got back — and they are separate on purpose, because
 * one is competência and the other is caixa.
 */

export interface MonthResultInput {
  /** Net profit of the period's sales — what `PricingService` already computes. */
  salesProfit: number;
  /** Everything recognised in the month whose category reduces the result. */
  expenses: number;
  /** What the owner pays themselves for the work. Null means never set. */
  ownerSalary: number | null;
}

export interface MonthResult {
  salesProfit: number;
  expenses: number;
  ownerSalary: number;
  result: number;
  isLoss: boolean;
  /**
   * True when no salary was ever set, so the result is silently pricing the
   * owner's labour at zero. Not an error — but the margin on every piece is
   * fiction until it is answered, and the pricing screen is built on that
   * margin.
   */
  ownerSalaryMissing: boolean;
}

export function monthResult(input: MonthResultInput): MonthResult {
  const salesProfit = round2(input.salesProfit);
  const expenses = round2(input.expenses);
  const ownerSalary = round2(input.ownerSalary ?? 0);
  const result = round2(salesProfit - expenses - ownerSalary);

  return {
    salesProfit,
    expenses,
    ownerSalary,
    result,
    isLoss: result < 0,
    ownerSalaryMissing: input.ownerSalary === null,
  };
}

export interface CapitalPositionInput {
  contributions: number;
  withdrawals: number;
  /** Stock valued at COST, over the variants that actually have one. */
  inventoryAtCost: number;
  /** Variants holding stock with no cost registered. Counted, never valued. */
  variantsWithoutCost: number;
}

export interface CapitalPosition {
  contributions: number;
  withdrawals: number;
  /** Owner money not yet taken back out. `contributions - withdrawals`. */
  stillIn: number;
  inventoryAtCost: number;
  variantsWithoutCost: number;
  /** True while some stock could not be valued, so the figure is a floor. */
  inventoryIsPartial: boolean;
}

/**
 * Three independent numbers, and deliberately NO total.
 *
 * "A loja já se pagou?" read as accumulated profit against accumulated
 * contribution compares competência with caixa: it answers "sim" with every
 * cent of that profit sitting on a shelf and nothing back in the owner's
 * pocket. The sentence they read is not the sentence the number says.
 *
 * So each figure here is checkable against something real — the bank statement,
 * or the shelf — and none of them promises to reconcile with the others. The
 * third one is what turns a red month into "you did not lose it, it turned into
 * shirts".
 */
export function capitalPosition(input: CapitalPositionInput): CapitalPosition {
  const contributions = round2(input.contributions);
  const withdrawals = round2(input.withdrawals);

  return {
    contributions,
    withdrawals,
    stillIn: round2(contributions - withdrawals),
    inventoryAtCost: round2(input.inventoryAtCost),
    variantsWithoutCost: input.variantsWithoutCost,
    inventoryIsPartial: input.variantsWithoutCost > 0,
  };
}
