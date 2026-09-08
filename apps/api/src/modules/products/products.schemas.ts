import { z } from 'zod';
import { PRODUCT_STATUSES, type StockLevel } from '../../domain/ecommerce/entities';
import { MAX_PAGE_SIZE } from '../../domain/ecommerce/types/pagination';

/**
 * Query values arrive as strings. `?status=` (the shape a cleared select emits)
 * means "no filter", not "invalid enum", so empty text collapses to undefined
 * before the real schema sees it.
 */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const STOCK_LEVELS = [
  'OUT_OF_STOCK',
  'LOW_STOCK',
  'IN_STOCK',
  'UNTRACKED',
] as const satisfies readonly StockLevel[];

export const PRODUCT_SORTS = [
  'name_asc',
  'name_desc',
  'price_asc',
  'price_desc',
  'updated_desc',
] as const;

export type ProductSort = (typeof PRODUCT_SORTS)[number];

/** Money in reais, snapped to the two decimals the Decimal(12,2) columns hold. */
const money = z
  .number({ invalid_type_error: 'Informe um valor numérico.' })
  .finite()
  .min(0, 'O valor não pode ser negativo.')
  .max(99_999_999.99, 'Valor acima do limite permitido.')
  .transform((value) => Math.round(value * 100) / 100);

const optionalNullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value));

const hasAnyField = (value: Record<string, unknown>): boolean =>
  Object.values(value).some((field) => field !== undefined);

const AT_LEAST_ONE_FIELD = { message: 'Informe ao menos um campo para atualizar.' };

// --- Queries ---------------------------------------------------------------

export const storeScopeQuery = z.object({
  storeId: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
});
export type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

export const listProductsQuery = z.object({
  page: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).optional(),
  ),
  perPage: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  ),
  search: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).max(200).optional(),
  ),
  status: z.preprocess(emptyToUndefined, z.enum(PRODUCT_STATUSES).optional()),
  stock: z.preprocess(emptyToUndefined, z.enum(STOCK_LEVELS).optional()),
  sort: z.preprocess(
    emptyToUndefined,
    z.enum(PRODUCT_SORTS).default('updated_desc'),
  ),
  storeId: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
});
export type ListProductsQuery = z.infer<typeof listProductsQuery>;

// --- Bodies ----------------------------------------------------------------

export const updateProductBody = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'O nome não pode ficar vazio.')
      .max(200)
      .optional(),
    description: optionalNullableText(20_000),
    status: z.enum(PRODUCT_STATUSES).optional(),
  })
  .refine(hasAnyField, AT_LEAST_ONE_FIELD);
export type UpdateProductBody = z.infer<typeof updateProductBody>;

export const updateVariantBody = z
  .object({
    price: money.optional(),
    compareAtPrice: money.nullable().optional(),
    costPrice: money.nullable().optional(),
    stock: z
      .number()
      .int('O estoque deve ser um número inteiro.')
      .min(0, 'O estoque não pode ser negativo.')
      .max(2_000_000_000)
      .optional(),
    sku: optionalNullableText(120),
  })
  .refine(hasAnyField, AT_LEAST_ONE_FIELD);
export type UpdateVariantBody = z.infer<typeof updateVariantBody>;
