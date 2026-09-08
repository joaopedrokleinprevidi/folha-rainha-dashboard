import { z } from 'zod';
import type {
  ExpenseCategory,
  ExpenseRecurrence,
  MonthKey,
} from '../../domain/finance/expenses';
import type { CapitalPosition, MonthResult } from '../../domain/finance/result';

/**
 * The finance surface: what the store spent, what the owner moved in and out,
 * and the two numbers those produce.
 *
 * Response shapes mirror `apps/web/types/api.ts` field for field — that file is
 * the contract and this is its server-side half.
 */

export const EXPENSE_CATEGORIES = [
  'PESSOAS',
  'FERRAMENTAS',
  'INSUMOS',
  'MARKETING',
  'EQUIPAMENTO',
  'IMPOSTOS',
  'FRETE_ENVIO',
  'COMPRA_MERCADORIA',
  'FRETE_COMPRA',
  'OUTROS',
] as const satisfies readonly ExpenseCategory[];

/** `YYYY-MM`. The only unambiguous way to name a month. */
const monthKeySchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Informe o mês no formato AAAA-MM.');

const money = z.coerce.number().min(0).max(100_000_000);
const optionalMonth = z.preprocess(
  (value) => (value === '' ? undefined : value),
  monthKeySchema.optional(),
);

export const financeMonthQuery = z.object({
  /** Defaults to the current month in the store's timezone. */
  month: optionalMonth,
  storeId: z.string().min(1).optional(),
});

export const createExpenseBody = z
  .object({
    description: z.string().trim().min(1).max(200),
    category: z.enum(EXPENSE_CATEGORIES),
    amount: money,
    recurrence: z.enum(['ONE_OFF', 'MONTHLY']).default('ONE_OFF'),
    /** ONE_OFF: the month the spend belongs to. Defaults to the current one. */
    competenceMonth: optionalMonth,
    /** MONTHLY: the window. `endsOn` null means still running. */
    startsOn: optionalMonth,
    endsOn: optionalMonth,
    /** Over how many months the RESULT carries a one-off spend. */
    recognitionMonths: z.coerce.number().int().min(1).max(120).default(1),
    /** The month the money left. Null while it has not. */
    paidOn: optionalMonth.nullable(),
    /** Splits the amount into N rows, one per month, each with its own due date. */
    installments: z.coerce.number().int().min(2).max(120).optional(),
    notes: z.string().trim().max(2000).optional(),
    storeId: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.recurrence === 'MONTHLY' && value.installments) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['installments'],
        message: 'Um gasto mensal não é parcelado — ele já se repete todo mês.',
      });
    }
    if (value.startsOn && value.endsOn && value.endsOn < value.startsOn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsOn'],
        message: 'O mês final não pode ser anterior ao inicial.',
      });
    }
  });

export const updateExpenseBody = z.object({
  description: z.string().trim().min(1).max(200).optional(),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  amount: money.optional(),
  /** Closes a recurring expense. Raising a value is a NEW row, never an edit. */
  endsOn: optionalMonth.nullable(),
  paidOn: optionalMonth.nullable(),
  notes: z.string().trim().max(2000).nullable().optional(),
  storeId: z.string().min(1).optional(),
});

export const createCapitalBody = z.object({
  direction: z.enum(['CONTRIBUTION', 'WITHDRAWAL']),
  amount: money,
  occurredOn: z.coerce.date(),
  notes: z.string().trim().max(2000).optional(),
  storeId: z.string().min(1).optional(),
});

export type FinanceMonthQuery = z.infer<typeof financeMonthQuery>;
export type CreateExpenseBody = z.infer<typeof createExpenseBody>;
export type UpdateExpenseBody = z.infer<typeof updateExpenseBody>;
export type CreateCapitalBody = z.infer<typeof createCapitalBody>;

export interface ExpenseDto {
  id: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  recurrence: ExpenseRecurrence;
  competenceMonth: MonthKey | null;
  startsOn: MonthKey | null;
  endsOn: MonthKey | null;
  recognitionMonths: number;
  paidOn: MonthKey | null;
  installmentIndex: number | null;
  installmentCount: number | null;
  source: 'MANUAL' | 'META_ADS';
  notes: string | null;
  /** What this row takes off THIS month's result. Zero for cash-only categories. */
  recognizedThisMonth: number;
  /** What it took out of the account THIS month. */
  cashThisMonth: number;
  /** False for the two categories already counted as CMV when the piece sells. */
  affectsResult: boolean;
}

export interface CapitalMovementDto {
  id: string;
  direction: 'CONTRIBUTION' | 'WITHDRAWAL';
  amount: number;
  occurredOn: string;
  notes: string | null;
}

/**
 * How much of the period's sales had a cost registered.
 *
 * Not decoration. `ProductVariant.costPrice` is optional and the engine treats
 * a missing cost as zero, so an incomplete catalog makes the result read HIGH —
 * and erring high is the dangerous direction: the owner reinvests, prices and
 * withdraws on a number that congratulates them.
 */
export interface CostCoverage {
  status: 'COMPLETE' | 'PARTIAL' | 'MISSING';
  ordersConsidered: number;
  ordersMissingCost: number;
  /** Variants in the catalog with no cost typed in yet. */
  variantsWithoutCost: number;
  variantsTotal: number;
  /**
   * Goods bought this month against the CMV actually recorded, which is the
   * cross-check no other tool makes: "você comprou R$ 3.000 de mercadoria e o
   * custo do que vendeu registrou R$ 0" is the sentence that catches an empty
   * cost catalog before the owner trusts the profit.
   */
  goodsPurchased: number;
  cogsRecorded: number;
}

export interface MonthFinance {
  month: MonthKey;
  result: MonthResult;
  capital: CapitalPosition;
  coverage: CostCoverage;
  /** The month's spend broken down by category, biggest first. */
  byCategory: { category: ExpenseCategory; amount: number; affectsResult: boolean }[];
  cashIn: number;
  cashOut: number;
}
