import { round2 } from '../pricing/profit';

/**
 * What a spend costs the month, and what it takes out of the account.
 *
 * Pure functions over plain values — no Prisma, no Nest, no timezone. The
 * service resolves a month in the store's timezone and hands this file a
 * `YYYY-MM` key, which is the only form in which a "month" is unambiguous.
 *
 * THE MODEL, stated plainly because the owner is going to trust it:
 *
 *   resultado do mês = lucro das vendas − gastos do mês − meu salário
 *   dinheiro do mês  = o que de fato entrou e saiu da conta
 *
 * Two axes that look like one and are deliberately independent:
 *
 * 1. HOW THE MONEY LEAVES — `paidOn` for a one-off, the window for a monthly
 *    charge, one row per instalment when it was split.
 * 2. HOW MANY MONTHS THE RESULT CARRIES IT — `recognitionMonths`.
 *
 * That separation is why a R$ 3.600 press costs the month the same thing
 * whether it went on the card in twelve or out in one Pix. It is NOT
 * depreciation: the Simples grants no deduction for that, and it would produce
 * a number the owner cannot check against anything.
 */

export type ExpenseCategory =
  | 'PESSOAS'
  | 'FERRAMENTAS'
  | 'INSUMOS'
  | 'MARKETING'
  | 'EQUIPAMENTO'
  | 'IMPOSTOS'
  | 'FRETE_ENVIO'
  | 'COMPRA_MERCADORIA'
  | 'FRETE_COMPRA'
  | 'OUTROS';

export type ExpenseRecurrence = 'ONE_OFF' | 'MONTHLY';

/** A month, as `YYYY-MM`. The only unambiguous way to name one. */
export type MonthKey = string;

export interface RecognizableExpense {
  amount: number;
  category: ExpenseCategory;
  recurrence: ExpenseRecurrence;
  /** ONE_OFF: the month the spend belongs to. Null for MONTHLY. */
  competenceMonth: MonthKey | null;
  /** MONTHLY: first month it applies to. */
  startsOn: MonthKey | null;
  /** MONTHLY: last month it applies to, inclusive. Null means still running. */
  endsOn: MonthKey | null;
  /** Over how many months the RESULT carries a one-off spend. 1 by default. */
  recognitionMonths: number;
  /** ONE_OFF: the month the money actually left. Null means it has not yet. */
  paidOn: MonthKey | null;
}

/**
 * Categories whose spend is NOT a cost of the month.
 *
 * Goods bought for resale become CMV when the piece sells, and the freight paid
 * to receive them belongs to the cost of that piece. Counting either here would
 * charge the same money twice.
 *
 * This is a property of the category, never a per-row choice. The question an
 * operator can actually answer is "did you already include this in the cost of
 * the piece?", and these two are the categories where the answer is always yes.
 */
const CASH_ONLY_CATEGORIES: ReadonlySet<ExpenseCategory> = new Set([
  'COMPRA_MERCADORIA',
  'FRETE_COMPRA',
]);

export function affectsResult(category: ExpenseCategory): boolean {
  return !CASH_ONLY_CATEGORIES.has(category);
}

/** The month a date falls in, as `YYYY-MM`. */
export function monthKey(date: Date): MonthKey {
  return date.toISOString().slice(0, 7);
}

/** Walks `delta` months from `month`, across year boundaries. */
export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [year, index] = split(month);
  const total = year * 12 + (index - 1) + delta;
  const shiftedYear = Math.floor(total / 12);
  const shiftedMonth = total - shiftedYear * 12 + 1;
  return `${String(shiftedYear).padStart(4, '0')}-${String(shiftedMonth).padStart(2, '0')}`;
}

/** How many months from `from` to `to`. Negative when `to` is earlier. */
export function monthsBetween(from: MonthKey, to: MonthKey): number {
  const [fromYear, fromMonth] = split(from);
  const [toYear, toMonth] = split(to);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

/**
 * The slice of this spend that reduces `month`'s result.
 *
 * A one-off divides evenly across `recognitionMonths`, with the leftover cents
 * landing on the LAST month so the parts add up to the whole — otherwise twelve
 * months of a R$ 100 spend total R$ 99,96 and the owner finds four cents nobody
 * can explain.
 */
export function recognizedInMonth(expense: RecognizableExpense, month: MonthKey): number {
  if (!affectsResult(expense.category)) return 0;

  if (expense.recurrence === 'MONTHLY') {
    return isWithinWindow(expense, month) ? round2(expense.amount) : 0;
  }

  if (!expense.competenceMonth) return 0;

  const months = Math.max(1, Math.trunc(expense.recognitionMonths));
  const index = monthsBetween(expense.competenceMonth, month);
  if (index < 0 || index >= months) return 0;

  const share = round2(expense.amount / months);
  if (index < months - 1) return share;
  return round2(expense.amount - share * (months - 1));
}

/**
 * What this spend took out of the account in `month`.
 *
 * Never spread: money leaves whole. A press recognised over twelve months still
 * empties the account on the day it was paid, and that gap between the two
 * numbers is the entire reason the second screen exists.
 */
export function cashInMonth(expense: RecognizableExpense, month: MonthKey): number {
  if (expense.recurrence === 'MONTHLY') {
    return isWithinWindow(expense, month) ? round2(expense.amount) : 0;
  }
  if (!expense.paidOn) return 0;
  return expense.paidOn === month ? round2(expense.amount) : 0;
}

function isWithinWindow(expense: RecognizableExpense, month: MonthKey): boolean {
  const start = expense.startsOn;
  if (start && month < start) return false;
  const end = expense.endsOn;
  if (end && month > end) return false;
  return true;
}

function split(month: MonthKey): [number, number] {
  const [year, index] = month.split('-');
  return [Number(year), Number(index)];
}
