import { Prisma } from '@prisma/client';
import type {
  OrderChannel as PrismaOrderChannel,
  OrderSource as PrismaOrderSource,
} from '@prisma/client';
import { z } from 'zod';
import {
  FULFILLMENT_STATUSES,
  PAYMENT_STATUSES,
} from '../../domain/ecommerce/entities';
import {
  netAdjustments,
  round2,
  type AdjustmentKind,
  type PaymentMethodKind,
} from '../../domain/pricing/profit';

/**
 * Manual sales and per-order adjustments.
 *
 * The owner also sells on Instagram and WhatsApp. Those orders exist nowhere
 * but here, so they are typed in by hand — and once typed in they have to move
 * stock, revenue and profit exactly like a synced sale, or every number on the
 * dashboard is quietly wrong.
 *
 * Nothing in this module knows which platform the store runs on. A manual sale
 * is ours, an adjustment is ours, and both keep working unchanged the day the
 * storefront moves to Shopify.
 *
 * Response shapes mirror `apps/web/types/api.ts` field for field.
 */

// --- Enums -----------------------------------------------------------------
//
// Declared as literal tuples (Zod needs those) and pinned to the generated
// Prisma unions, so adding a channel to the schema without teaching this
// surface about it fails the build instead of failing at runtime.

export const ORDER_SOURCES = [
  'PLATFORM',
  'MANUAL',
] as const satisfies readonly PrismaOrderSource[];
export type OrderSource = (typeof ORDER_SOURCES)[number];

export const ORDER_CHANNELS = [
  'ONLINE_STORE',
  'INSTAGRAM',
  'WHATSAPP',
  'IN_PERSON',
  'MARKETPLACE',
  'OTHER',
] as const satisfies readonly PrismaOrderChannel[];
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

/** Pinned to the profit engine's union: `netAdjustments()` owns the signs. */
export const ADJUSTMENT_KINDS = [
  'EXTRA_COST',
  'EXTRA_FEE',
  'EXTRA_DISCOUNT',
  'EXTRA_INCOME',
] as const satisfies readonly AdjustmentKind[];

/** Same trick, for the payment methods the fee rules are written against. */
export const PAYMENT_METHOD_KINDS = [
  'PIX',
  'CREDIT_CARD',
  'DEBIT_CARD',
  'BOLETO',
  'WALLET',
  'BANK_TRANSFER',
  'CASH',
  'OTHER',
] as const satisfies readonly PaymentMethodKind[];

// --- Limits ----------------------------------------------------------------

/** Decimal(12, 2) in the schema, so this is the largest storable amount. */
const MAX_MONEY = 9_999_999_999.99;
/** A hand-typed sale is a handful of lines, never a data import. */
export const MAX_SALE_ITEMS = 200;
const MAX_QUANTITY = 10_000;
/** A card sale is never split into more instalments than this in Brazil. */
const MAX_INSTALLMENTS = 36;

// --- Parsing helpers -------------------------------------------------------

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** A cleared query filter reaches the API as `?storeId=`; blank means absent. */
function param<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(emptyToUndefined, schema);
}

/** A cleared form field posts `""`; for an optional column that means "none". */
const nullableText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .max(max)
      .nullish()
      .transform((value) => value ?? null),
  );

/** Money always lands on two decimals, using the engine's own rounding. */
const money = (message: string) =>
  z
    .number({ invalid_type_error: message })
    .finite(message)
    .min(0, 'O valor não pode ser negativo.')
    .max(MAX_MONEY)
    .transform(round2);

const nullableMoney = (message: string) =>
  money(message)
    .nullish()
    .transform((value) => value ?? null);

/**
 * Accepts `AAAA-MM-DD` or a full ISO timestamp. A bare calendar day is read as
 * local midday rather than midnight so that the store's own timezone cannot
 * push the sale into the previous day on the dashboard.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const optionalInstant = param(
  z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(Date.parse(normalizeInstant(value))),
      'Informe uma data válida (AAAA-MM-DD).',
    )
    .transform((value) => new Date(normalizeInstant(value)))
    .optional(),
);

function normalizeInstant(value: string): string {
  return DATE_ONLY.test(value) ? `${value}T12:00:00.000Z` : value;
}

const idText = (label: string) => z.string().trim().min(1, label).max(60);

// --- Queries ---------------------------------------------------------------

export const storeScopeQuery = z.object({
  storeId: param(z.string().trim().min(1).max(60).optional()),
});
export type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

// --- Manual sale bodies ----------------------------------------------------

const manualSaleItem = z.object({
  variantId: idText('Informe a variação vendida.'),
  quantity: z
    .number({ invalid_type_error: 'Informe a quantidade.' })
    .int('A quantidade deve ser um número inteiro.')
    .min(1, 'A quantidade mínima é 1.')
    .max(MAX_QUANTITY),
  /** Absent means "sell it at the variant's current price". */
  unitPrice: money('Informe um preço válido.').optional(),
});
export type ManualSaleItem = z.infer<typeof manualSaleItem>;

/** A new customer typed straight into the sale form. */
const manualSaleCustomer = z.object({
  name: z.string().trim().min(1, 'Informe o nome do cliente.').max(160),
  email: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .email('Informe um e-mail válido.')
      .max(180)
      .nullish()
      .transform((value) => value ?? null),
  ),
  phone: nullableText(40),
});
export type ManualSaleCustomer = z.infer<typeof manualSaleCustomer>;

/**
 * Everything the payment side of an order needs, shared by create and update
 * so the two surfaces cannot drift into validating the same field differently.
 */
const paymentShape = {
  paymentMethodKind: z.enum(PAYMENT_METHOD_KINDS, {
    errorMap: () => ({ message: 'Meio de pagamento inválido.' }),
  }),
  cardBrand: nullableText(60),
  installments: z
    .number({ invalid_type_error: 'Informe o número de parcelas.' })
    .int('Informe um número inteiro de parcelas.')
    .min(1, 'O número de parcelas começa em 1.')
    .max(MAX_INSTALLMENTS)
    .nullish()
    .transform((value) => value ?? null),
  gateway: nullableText(80),
  /** Overrides the fee rules for THIS sale only. Null means "use the rules". */
  feeOverride: nullableMoney('Informe uma taxa válida.'),
};

export const createManualSaleBody = z
  .object({
    placedAt: optionalInstant,
    channel: z.enum(ORDER_CHANNELS, {
      errorMap: () => ({ message: 'Canal de venda inválido.' }),
    }),
    customerId: idText('Informe o cliente.').optional(),
    customer: manualSaleCustomer.optional(),
    items: z
      .array(manualSaleItem)
      .min(1, 'Adicione ao menos um item à venda.')
      .max(MAX_SALE_ITEMS, `Envie no máximo ${MAX_SALE_ITEMS} itens por venda.`),
    discount: money('Informe um desconto válido.').default(0),
    shipping: money('Informe um frete válido.').default(0),
    ...paymentShape,
    /** Produced for this order, so the shelf was never touched. */
    isOnDemand: z.boolean().default(false),
    notes: nullableText(5_000),
    couponCode: z.preprocess(
      emptyToUndefined,
      z.string().trim().min(1).max(80).optional(),
    ),
    paymentStatus: z.enum(PAYMENT_STATUSES).default('PAID'),
    fulfillmentStatus: z.enum(FULFILLMENT_STATUSES).default('DELIVERED'),
    storeId: idText('Informe a loja.').optional(),
  })
  .refine((body) => !(body.customerId && body.customer), {
    message: 'Escolha um cliente existente ou cadastre um novo, não os dois.',
    path: ['customer'],
  });
export type CreateManualSaleBody = z.infer<typeof createManualSaleBody>;

/**
 * Items are deliberately NOT editable.
 *
 * Changing a line would have to move stock, re-price the order and re-cut every
 * commission it generated; doing that half-right is worse than not doing it, so
 * the operator deletes the sale and types it again. `items` is declared here
 * only so that sending it gets that answer instead of being silently ignored.
 */
export const updateManualSaleBody = z
  .object({
    placedAt: optionalInstant,
    channel: z
      .enum(ORDER_CHANNELS, {
        errorMap: () => ({ message: 'Canal de venda inválido.' }),
      })
      .optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    fulfillmentStatus: z.enum(FULFILLMENT_STATUSES).optional(),
    paymentMethodKind: paymentShape.paymentMethodKind.optional(),
    cardBrand: paymentShape.cardBrand.optional(),
    installments: paymentShape.installments.optional(),
    gateway: paymentShape.gateway.optional(),
    feeOverride: paymentShape.feeOverride.optional(),
    notes: nullableText(5_000).optional(),
    discount: money('Informe um desconto válido.').optional(),
    shipping: money('Informe um frete válido.').optional(),
    items: z.undefined({
      errorMap: () => ({
        message:
          'Os itens de uma venda não podem ser editados. Exclua a venda e cadastre-a novamente.',
      }),
    }),
  })
  .refine(
    (body) =>
      Object.entries(body).some(
        ([key, value]) => key !== 'items' && value !== undefined,
      ),
    { message: 'Informe ao menos um campo para atualizar.' },
  );
export type UpdateManualSaleBody = z.infer<typeof updateManualSaleBody>;

// --- Adjustment body -------------------------------------------------------

/**
 * `amount` is ALWAYS positive. The kind is what decides whether the money left
 * or came back, and `netAdjustments()` in the profit engine owns that
 * conversion — negating here would give the convention two homes and one of
 * them would eventually be wrong.
 */
export const createAdjustmentBody = z.object({
  kind: z.enum(ADJUSTMENT_KINDS, {
    errorMap: () => ({ message: 'Tipo de lançamento inválido.' }),
  }),
  description: z
    .string()
    .trim()
    .min(1, 'Descreva o lançamento.')
    .max(300),
  amount: money('Informe um valor válido.').refine(
    (value) => value > 0,
    'O valor deve ser maior que zero.',
  ),
  productId: param(z.string().trim().min(1).max(60).optional()),
  variantId: param(z.string().trim().min(1).max(60).optional()),
});
export type CreateAdjustmentBody = z.infer<typeof createAdjustmentBody>;

// --- Responses -------------------------------------------------------------
// Mirrors apps/web/types/api.ts exactly. Money is a plain number in reais and
// dates are ISO strings; Prisma Decimal never leaves the service layer.

export interface OrderAdjustmentDto {
  id: string;
  orderId: string;
  orderNumber: number;
  orderPlacedAt: string;
  productId: string | null;
  productName: string | null;
  variantId: string | null;
  variantName: string | null;
  sku: string | null;
  kind: AdjustmentKind;
  description: string;
  /** Always positive, as stored. `kind` decides the direction. */
  amount: number;
  /** What it does to profit: positive costs money, negative adds it. */
  signedAmount: number;
  createdAt: string;
}

/**
 * One shape for every adjustment read, wherever it is read from — the order's
 * own detail, the order's list, or a product's history of surprises.
 */
export const orderAdjustmentSelect = {
  id: true,
  orderId: true,
  productId: true,
  variantId: true,
  kind: true,
  description: true,
  amount: true,
  createdAt: true,
  order: { select: { number: true, placedAt: true } },
  product: { select: { name: true } },
  variant: { select: { name: true, sku: true } },
} satisfies Prisma.OrderAdjustmentSelect;

export type OrderAdjustmentRow = Prisma.OrderAdjustmentGetPayload<{
  select: typeof orderAdjustmentSelect;
}>;

export function toOrderAdjustmentDto(
  row: OrderAdjustmentRow,
): OrderAdjustmentDto {
  const amount = Number(row.amount);

  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: row.order.number,
    orderPlacedAt: row.order.placedAt.toISOString(),
    productId: row.productId,
    productName: row.product?.name ?? null,
    variantId: row.variantId,
    variantName: row.variant?.name ?? null,
    sku: row.variant?.sku ?? null,
    kind: row.kind,
    description: row.description,
    amount,
    signedAmount: netAdjustments([{ kind: row.kind, amount }]),
    createdAt: row.createdAt.toISOString(),
  };
}

/** Newest first: the surprise the operator just recorded is the one they want. */
export const ADJUSTMENT_ORDER_BY = [
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.OrderAdjustmentOrderByWithRelationInput[];
