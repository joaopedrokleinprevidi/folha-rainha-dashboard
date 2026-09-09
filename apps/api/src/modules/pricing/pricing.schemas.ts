import { z } from 'zod';
import { MAX_PAGE_SIZE } from '../../domain/ecommerce/types/pagination';
import type { PaymentMethodKind } from '../../domain/pricing/profit';
import { DATE_RANGE_PRESETS, DEFAULT_DATE_RANGE_PRESET } from '../analytics/date-range';
import { ORDER_CHANNELS, ORDER_SOURCES } from '../sales/sales.schemas';

/**
 * Query and body validation for the pricing routes.
 *
 * Everything arrives as a string off the wire, so blanks are normalised to
 * `undefined` first — `?range=` from a cleared select must behave like a
 * missing parameter instead of failing with a 422.
 */

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** Decimal(12, 2) in the schema, so this is the largest storable amount. */
const MAX_MONEY = 9_999_999_999.99;

/** Percentages are Decimal(6, 3); no acquirer charges more than 100%. */
const MAX_PERCENT = 100;

/** A card sale is never split into more instalments than this in Brazil. */
const MAX_INSTALLMENTS = 36;

export const PAYMENT_METHODS = [
  'PIX',
  'CREDIT_CARD',
  'DEBIT_CARD',
  'BOLETO',
  'WALLET',
  'BANK_TRANSFER',
  'CASH',
  'OTHER',
] as const satisfies readonly PaymentMethodKind[];

export const PRODUCT_PROFIT_SORTS = [
  'profit_desc',
  'margin_desc',
  'margin_asc',
  'revenue_desc',
  'units_desc',
] as const;
export type ProductProfitSort = (typeof PRODUCT_PROFIT_SORTS)[number];

export const PRODUCT_PROFIT_GROUPINGS = ['product', 'variant'] as const;
export type ProductProfitGrouping = (typeof PRODUCT_PROFIT_GROUPINGS)[number];

/** At most this many cost edits in one PATCH — a screenful, not a migration. */
export const MAX_COST_UPDATES = 200;

// --- Reusable pieces -------------------------------------------------------

const optionalText = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).optional(),
);

const optionalDate = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(new Date(value).getTime()),
      'Data inválida. Use o formato AAAA-MM-DD.',
    )
    .optional(),
);

const optionalBoolean = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return undefined;
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return value;
}, z.boolean().optional());

const pageShape = {
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).optional()),
  perPage: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  ),
};

const rangeShape = {
  range: z.preprocess(
    emptyToUndefined,
    z.enum(DATE_RANGE_PRESETS).default(DEFAULT_DATE_RANGE_PRESET),
  ),
  from: optionalDate,
  to: optionalDate,
  storeId: optionalText,
};

/**
 * Slicing dimensions shared by the overview and the per-product view.
 *
 * They live next to rangeShape so both endpoints accept exactly the same set —
 * a filter the UI offers on one screen and the other silently ignores is worse
 * than no filter at all.
 */
const filterShape = {
  channel: z.preprocess(emptyToUndefined, z.enum(ORDER_CHANNELS).optional()),
  source: z.preprocess(emptyToUndefined, z.enum(ORDER_SOURCES).optional()),
  paymentMethod: z.preprocess(emptyToUndefined, z.enum(PAYMENT_METHODS).optional()),
  category: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(120).optional()),
};

/** A custom window is meaningless without both ends of it. */
const requireCustomBounds = (
  value: { range?: unknown; from?: unknown; to?: unknown },
  ctx: z.RefinementCtx,
): void => {
  if (value.range !== 'custom') return;

  if (!value.from) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Informe a data inicial do período personalizado.',
    });
  }
  if (!value.to) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'Informe a data final do período personalizado.',
    });
  }
};

/**
 * `null` clears the field (the rule becomes a catch-all on it); an absent key
 * leaves it alone. A cleared input arrives as "" and means the same as null,
 * which is why the blank is folded in before validation rather than rejected.
 */
const nullableText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .min(1)
      .max(max)
      .nullish()
      .transform((value) => value ?? null),
  );

const nullableInstallments = z
  .number()
  .int('Informe um número inteiro de parcelas.')
  .min(1, 'O número de parcelas começa em 1.')
  .max(MAX_INSTALLMENTS)
  .nullish()
  .transform((value) => value ?? null);

// --- Queries ---------------------------------------------------------------

export const storeScopeQuery = z.object({ storeId: optionalText });
export type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

export const pricingOverviewQuery = z
  .object({ ...rangeShape, ...filterShape })
  .superRefine(requireCustomBounds);
export type PricingOverviewQuery = z.infer<typeof pricingOverviewQuery>;

export const productProfitQuery = z
  .object({
    ...rangeShape,
    ...filterShape,
    ...pageShape,
    sort: z.preprocess(
      emptyToUndefined,
      z.enum(PRODUCT_PROFIT_SORTS).default('profit_desc'),
    ),
    groupBy: z.preprocess(
      emptyToUndefined,
      z.enum(PRODUCT_PROFIT_GROUPINGS).default('product'),
    ),
  })
  .superRefine(requireCustomBounds);
export type ProductProfitQuery = z.infer<typeof productProfitQuery>;

export const listCostsQuery = z.object({
  ...pageShape,
  search: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(200).optional()),
  /** True narrows the list to the variants that still have no cost. */
  missing: optionalBoolean,
  storeId: optionalText,
});
export type ListCostsQuery = z.infer<typeof listCostsQuery>;

/**
 * A ficha de preço de uma variação.
 *
 * `discounts` chega como "PIX:5,BOLETO:3": desconto por meio de pagamento, em
 * pontos percentuais. Um desconto de Pix é uma política da loja e não existe em
 * nenhuma tabela — modelá-lo agora seria inventar um cadastro para responder um
 * "e se". Ele entra como parâmetro do cálculo, do mesmo jeito que a margem alvo.
 */
export const priceSheetQuery = z.object({
  variantId: z.string().trim().min(1).max(64),
  targetMargin: z.coerce.number().min(0).max(95).default(60),
  /** Comissão de parceiro no cenário, em pontos percentuais. */
  commissionPercent: z.coerce.number().min(0).max(90).default(0),
  /**
   * O canal do "e se". Omitido, as regras condicionadas a canal simplesmente
   * não entram — o mesmo critério que `matchesSale` usa para um pedido que não
   * diz de onde veio.
   */
  channel: z.preprocess(emptyToUndefined, z.enum(ORDER_CHANNELS).optional()),
  discounts: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
  storeId: optionalText,
});
export type PriceSheetQuery = z.infer<typeof priceSheetQuery>;

// --- Bodies ----------------------------------------------------------------

export const updateCostsBody = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1).max(64),
        costPrice: z
          .number({ invalid_type_error: 'Informe um custo válido.' })
          .min(0, 'O custo não pode ser negativo.')
          .max(MAX_MONEY)
          .nullable(),
      }),
    )
    .min(1, 'Informe ao menos uma variação.')
    .max(MAX_COST_UPDATES, `Envie no máximo ${MAX_COST_UPDATES} variações por vez.`),
});
export type UpdateCostsBody = z.infer<typeof updateCostsBody>;

const feeRuleShape = {
  label: z.string().trim().min(1, 'Dê um nome à regra.').max(120),
  gateway: nullableText(80),
  method: z.enum(PAYMENT_METHODS, {
    errorMap: () => ({ message: 'Meio de pagamento inválido.' }),
  }),
  cardBrand: nullableText(60),
  installmentsMin: nullableInstallments,
  installmentsMax: nullableInstallments,
  percentFee: z
    .number({ invalid_type_error: 'Informe a taxa percentual.' })
    .min(0, 'A taxa não pode ser negativa.')
    .max(MAX_PERCENT, 'A taxa percentual não pode passar de 100%.'),
  fixedFee: z
    .number({ invalid_type_error: 'Informe a taxa fixa.' })
    .min(0, 'A taxa não pode ser negativa.')
    .max(MAX_MONEY),
  priority: z.number().int().min(-1_000).max(1_000).default(0),
  isActive: z.boolean().default(true),
  notes: nullableText(1_000),
};

/** An inverted range would silently match nothing, so it is rejected. */
const requireOrderedInstallments = (
  value: { installmentsMin?: number | null; installmentsMax?: number | null },
  ctx: z.RefinementCtx,
): void => {
  const { installmentsMin: min, installmentsMax: max } = value;
  if (min === null || min === undefined) return;
  if (max === null || max === undefined) return;
  if (min <= max) return;

  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ['installmentsMax'],
    message: 'O número final de parcelas deve ser maior ou igual ao inicial.',
  });
};

export const createFeeRuleBody = z
  .object(feeRuleShape)
  .superRefine(requireOrderedInstallments);
export type CreateFeeRuleBody = z.infer<typeof createFeeRuleBody>;

export const updateFeeRuleBody = z
  .object(feeRuleShape)
  .partial()
  .superRefine(requireOrderedInstallments);
export type UpdateFeeRuleBody = z.infer<typeof updateFeeRuleBody>;

// --- Cost rules -------------------------------------------------------------

export const COST_RULE_SCOPES = ['STORE', 'CATEGORY', 'PRODUCT', 'VARIANT'] as const;
export const COST_RULE_BASES = ['PER_UNIT', 'PERCENT_OF_PRICE'] as const;

const costRuleShape = {
  /**
   * Also the grouping key. Two rules with the SAME name are the same cost
   * declared at different levels and the narrowest wins; different names are
   * different costs and they add up.
   */
  label: z.string().trim().min(1).max(80),
  scope: z.enum(COST_RULE_SCOPES),
  categoryName: z.string().trim().min(1).max(120).optional(),
  productId: z.string().min(1).optional(),
  variantId: z.string().min(1).optional(),
  basis: z.enum(COST_RULE_BASES),
  /** Reais per unit, or percent of the unit price. */
  value: z.coerce.number().min(0).max(1_000_000),
  startsOn: z.coerce.date().optional(),
  endsOn: z.coerce.date().optional(),
  /** Vazio significa "sempre". O caso comum nao pode exigir preenchimento. */
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)).default([]),
  channels: z.array(z.enum(ORDER_CHANNELS)).default([]),
  priority: z.coerce.number().int().min(0).max(1000).default(0),
  isActive: z.coerce.boolean().default(true),
  notes: z.string().trim().max(2000).optional(),
  storeId: z.string().min(1).optional(),
};

/** A rule aimed at nothing would silently never apply — worse than an error. */
const requireScopeTarget = (
  value: { scope?: string; categoryName?: string; productId?: string; variantId?: string },
  ctx: z.RefinementCtx,
): void => {
  const required: Record<string, [keyof typeof value, string]> = {
    CATEGORY: ['categoryName', 'Escolha a categoria em que a regra se aplica.'],
    PRODUCT: ['productId', 'Escolha o produto em que a regra se aplica.'],
    VARIANT: ['variantId', 'Escolha a variação em que a regra se aplica.'],
  };

  const expected = value.scope ? required[value.scope] : undefined;
  if (!expected) return;

  const [field, message] = expected;
  if (!value[field]) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
  }
};

export const createCostRuleBody = z.object(costRuleShape).superRefine(requireScopeTarget);
export type CreateCostRuleBody = z.infer<typeof createCostRuleBody>;

export const updateCostRuleBody = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  value: z.coerce.number().min(0).max(1_000_000).optional(),
  priority: z.coerce.number().int().min(0).max(1000).optional(),
  isActive: z.coerce.boolean().optional(),
  /** Closing a rule is how a value CHANGES. Editing it in place rewrites history. */
  endsOn: z.coerce.date().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  storeId: z.string().min(1).optional(),
});
export type UpdateCostRuleBody = z.infer<typeof updateCostRuleBody>;

export interface CostRuleDto {
  id: string;
  label: string;
  scope: (typeof COST_RULE_SCOPES)[number];
  categoryName: string | null;
  productId: string | null;
  variantId: string | null;
  basis: (typeof COST_RULE_BASES)[number];
  value: number;
  startsOn: string | null;
  endsOn: string | null;
  priority: number;
  isActive: boolean;
  /** Vazio significa "sempre". */
  paymentMethods: PaymentMethodKind[];
  channels: (typeof ORDER_CHANNELS)[number][];
  notes: string | null;
}
