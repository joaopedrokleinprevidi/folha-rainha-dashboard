import { z } from 'zod';
import type { StockLevel } from '../../domain/ecommerce/entities';
import { MAX_PAGE_SIZE } from '../../domain/ecommerce/types/pagination';

/** `?level=` from a cleared select means "no filter", not an invalid enum. */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const STOCK_LEVELS = [
  'OUT_OF_STOCK',
  'LOW_STOCK',
  'IN_STOCK',
  'UNTRACKED',
] as const satisfies readonly StockLevel[];

export const listInventoryQuery = z.object({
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
  level: z.preprocess(emptyToUndefined, z.enum(STOCK_LEVELS).optional()),
  storeId: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
});
export type ListInventoryQuery = z.infer<typeof listInventoryQuery>;

export const storeScopeQuery = z.object({
  storeId: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
});
export type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

export const updateStockBody = z.object({
  stock: z
    .number({
      required_error: 'Informe a quantidade em estoque.',
      invalid_type_error: 'Informe a quantidade em estoque.',
    })
    .int('O estoque deve ser um número inteiro.')
    .min(0, 'O estoque não pode ser negativo.')
    .max(2_000_000_000),
});
export type UpdateStockBody = z.infer<typeof updateStockBody>;
