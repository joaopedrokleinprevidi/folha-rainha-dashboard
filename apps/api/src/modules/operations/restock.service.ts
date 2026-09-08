import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  lastCalendarDays,
  money,
  revenueOrderFilter,
  type RestockQuery,
  type RestockResponse,
  type RestockRow,
} from './operations.schemas';

/**
 * What to buy, and how much of it.
 *
 * The whole screen is four numbers per variant:
 *
 *   unidades vendidas  = quantidade vendida na janela (só pedidos válidos)
 *   velocidade diária  = unidades vendidas ÷ dias da janela
 *   dias de estoque    = estoque ÷ velocidade diária
 *   sugestão de compra = teto(velocidade × dias de cobertura) − estoque
 *
 * Two decisions worth stating, because the buying list is only as good as they
 * are. First, velocity is measured over CALENDAR days in the store's timezone,
 * the same boundaries the revenue charts use, so "30 dias" means the same thing
 * on every screen. Second, the suggestion is derived from the same rounded
 * velocity the row displays — a shopper who redoes the multiplication by hand
 * must land on the number we printed.
 */

const VARIANT_SELECT = {
  id: true,
  name: true,
  sku: true,
  price: true,
  costPrice: true,
  stock: true,
  product: { select: { id: true, name: true, imageUrl: true } },
} satisfies Prisma.ProductVariantSelect;

type RestockVariant = Prisma.ProductVariantGetPayload<{
  select: typeof VARIANT_SELECT;
}>;

@Injectable()
export class RestockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: RestockQuery): Promise<RestockResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const window = lastCalendarDays(query.lookbackDays, store.timezone);

    const sold = await this.prisma.orderItem.groupBy({
      by: ['variantId'],
      where: {
        variantId: { not: null },
        order: {
          storeId: store.id,
          ...revenueOrderFilter,
          placedAt: { gte: window.start, lt: window.end },
        },
      },
      _sum: { quantity: true },
    });

    const unitsByVariant = new Map<string, number>();
    for (const row of sold) {
      if (row.variantId) unitsByVariant.set(row.variantId, row._sum.quantity ?? 0);
    }

    const variants = await this.prisma.productVariant.findMany({
      where: {
        product: { storeId: store.id },
        stockManaged: true,
        stock: { not: null },
        OR: [
          { id: { in: [...unitsByVariant.keys()] } },
          // Oversold: negative stock is a shortage even with no sale in the
          // window, and it is exactly what an operator needs to see first.
          { stock: { lt: 0 } },
        ],
      },
      select: VARIANT_SELECT,
    });

    const items = variants
      .map((variant) =>
        toRestockRow(
          variant,
          unitsByVariant.get(variant.id) ?? 0,
          query.lookbackDays,
          query.coverDays,
        ),
      )
      .filter((row) => row.suggestedQuantity > 0)
      .sort(byUrgency)
      .slice(0, query.limit);

    return {
      items,
      lookbackDays: query.lookbackDays,
      coverDays: query.coverDays,
      estimatedCost: estimateCost(items),
    };
  }
}

// --- Pure helpers ----------------------------------------------------------

function toRestockRow(
  variant: RestockVariant,
  unitsSold: number,
  lookbackDays: number,
  coverDays: number,
): RestockRow {
  const stock = variant.stock ?? 0;
  const dailyVelocity = round(unitsSold / lookbackDays, 4);
  const target = dailyVelocity > 0 ? Math.ceil(round(dailyVelocity * coverDays, 6)) : 0;

  return {
    variantId: variant.id,
    productId: variant.product.id,
    productName: variant.product.name,
    variantName: variant.name,
    sku: variant.sku,
    imageUrl: variant.product.imageUrl,
    stock,
    dailyVelocity,
    daysOfStock: dailyVelocity > 0 ? round(stock / dailyVelocity, 1) : null,
    unitsSold,
    suggestedQuantity: Math.max(0, target - stock),
    price: Number(variant.price),
    costPrice: variant.costPrice === null ? null : Number(variant.costPrice),
  };
}

/** Running out soonest first; "nunca vende" has no due date, so it goes last. */
function byUrgency(a: RestockRow, b: RestockRow): number {
  if (a.daysOfStock !== b.daysOfStock) {
    if (a.daysOfStock === null) return 1;
    if (b.daysOfStock === null) return -1;
    return a.daysOfStock - b.daysOfStock;
  }
  if (a.suggestedQuantity !== b.suggestedQuantity) {
    return b.suggestedQuantity - a.suggestedQuantity;
  }
  return a.productName.localeCompare(b.productName, 'pt-BR');
}

/**
 * Null rather than zero when no suggested row has a cost: an order sheet that
 * claims to cost R$ 0,00 is worse than one that admits it does not know.
 */
function estimateCost(items: readonly RestockRow[]): number | null {
  const priced = items.filter((row) => row.costPrice !== null);
  if (priced.length === 0) return null;

  return money(
    priced.reduce(
      (total, row) => total + row.suggestedQuantity * (row.costPrice ?? 0),
      0,
    ),
  );
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}
