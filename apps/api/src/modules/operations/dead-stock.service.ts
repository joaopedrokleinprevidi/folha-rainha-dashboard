import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  buildPage,
  normalizePageRequest,
} from '../../domain/ecommerce/types/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  EXCLUDED_ORDER_STATUSES_SQL,
  REVENUE_PAYMENT_STATUSES_SQL,
  daysSince,
  lastCalendarDays,
  money,
  toNumber,
  utcInstant,
  type DeadStockQuery,
  type DeadStockResponse,
  type DeadStockRow,
} from './operations.schemas';

/**
 * Capital sleeping on the shelf.
 *
 * A variant is dead stock when it still has units and has not sold a single
 * one inside the threshold. A variant that NEVER sold is measured from the
 * product's `createdAt` instead, which is deliberately conservative: a product
 * synced last week cannot be accused of not selling for 90 days.
 *
 * `tiedUpValue = estoque × (custo ?? preço)`. Cost is what the money actually
 * cost the store; price is the honest stand-in when no cost was ever entered.
 *
 * The candidate set is resolved in SQL because "when did this variant last
 * sell" is a MAX over the order history per variant — computing it in JS would
 * mean loading every order item in the store to rank a single page.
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

type DeadStockVariant = Prisma.ProductVariantGetPayload<{
  select: typeof VARIANT_SELECT;
}>;

interface CandidateRow {
  variantId: string;
  lastSoldAt: Date | null;
}

interface TotalsRow {
  total: number;
  tiedUp: Prisma.Decimal | null;
}

@Injectable()
export class DeadStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: DeadStockQuery): Promise<DeadStockResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const thresholdDays = query.thresholdDays ?? store.deadStockDays;
    const request = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });

    // A sale on the first day of the window still counts as recent, so the
    // cutoff is exactly where the "últimos N dias" window opens.
    const cutoff = lastCalendarDays(thresholdDays, store.timezone).start;
    const candidates = this.candidateSql(store.id, cutoff);
    const now = new Date();

    const [rows, [totals]] = await Promise.all([
      this.prisma.$queryRaw<CandidateRow[]>`
        WITH candidate AS (${candidates})
        SELECT "variantId", "lastSoldAt"
        FROM candidate
        ORDER BY "tiedUpValue" DESC, "variantId" ASC
        LIMIT ${request.perPage}
        OFFSET ${(request.page - 1) * request.perPage}
      `,
      this.prisma.$queryRaw<TotalsRow[]>`
        WITH candidate AS (${candidates})
        SELECT COUNT(*)::int AS "total", COALESCE(SUM("tiedUpValue"), 0) AS "tiedUp"
        FROM candidate
      `,
    ]);

    const lastSoldByVariant = new Map(
      rows.map((row): [string, Date | null] => [row.variantId, row.lastSoldAt]),
    );
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: rows.map((row) => row.variantId) } },
      select: VARIANT_SELECT,
    });
    const byId = new Map(
      variants.map((variant): [string, DeadStockVariant] => [variant.id, variant]),
    );

    // Re-ordered by the ranking SQL produced: `findMany` gives no guarantee.
    const items = rows
      .map((row) => byId.get(row.variantId))
      .filter((variant): variant is DeadStockVariant => variant !== undefined)
      .map((variant) =>
        toDeadStockRow(variant, lastSoldByVariant.get(variant.id) ?? null, now),
      );

    return {
      ...buildPage(items, totals?.total ?? 0, request),
      thresholdDays,
      totalTiedUpValue: money(toNumber(totals?.tiedUp)),
    };
  }

  /**
   * Every variant that qualifies, with the value it ties up and the date of its
   * last sale. The LATERAL join is the per-variant "last sale" lookup; the
   * COALESCE in the WHERE is what makes "never sold" and "sold long ago" the
   * same predicate.
   */
  private candidateSql(storeId: string, cutoff: Date): Prisma.Sql {
    return Prisma.sql`
      SELECT v."id" AS "variantId",
             (v."stock" * COALESCE(v."costPrice", v."price")) AS "tiedUpValue",
             ls."lastSoldAt" AS "lastSoldAt"
      FROM "product_variants" v
      JOIN "products" p ON p."id" = v."productId"
      LEFT JOIN LATERAL (
        SELECT MAX(o."placedAt") AS "lastSoldAt"
        FROM "order_items" oi
        JOIN "orders" o ON o."id" = oi."orderId"
        WHERE oi."variantId" = v."id"
          AND o."storeId" = p."storeId"
          AND o."status"::text NOT IN (${EXCLUDED_ORDER_STATUSES_SQL})
          AND o."paymentStatus"::text IN (${REVENUE_PAYMENT_STATUSES_SQL})
      ) ls ON TRUE
      WHERE p."storeId" = ${storeId}
        AND v."stockManaged" = TRUE
        AND v."stock" > 0
        AND COALESCE(ls."lastSoldAt", p."createdAt") < ${utcInstant(cutoff)}
    `;
  }
}

function toDeadStockRow(
  variant: DeadStockVariant,
  lastSoldAt: Date | null,
  now: Date,
): DeadStockRow {
  const stock = variant.stock ?? 0;
  const price = Number(variant.price);
  const costPrice = variant.costPrice === null ? null : Number(variant.costPrice);

  return {
    variantId: variant.id,
    productId: variant.product.id,
    productName: variant.product.name,
    variantName: variant.name,
    sku: variant.sku,
    imageUrl: variant.product.imageUrl,
    stock,
    price,
    costPrice,
    tiedUpValue: money(stock * (costPrice ?? price)),
    lastSoldAt: lastSoldAt?.toISOString() ?? null,
    // Null, not a big number: a variant that never sold has no last sale to
    // count days from, and the product's creation date is not one.
    daysSinceLastSale: lastSoldAt ? daysSince(lastSoldAt, now) : null,
  };
}
