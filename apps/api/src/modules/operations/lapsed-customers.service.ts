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
  type LapsedCustomerRow,
  type LapsedCustomersQuery,
  type LapsedCustomersResponse,
} from './operations.schemas';

/**
 * Customers who used to buy and stopped.
 *
 * The screen is a win-back list, so it deliberately excludes one-time buyers:
 * someone who bought once and left never established a habit, while someone
 * with `minOrders` purchases who has gone quiet for `thresholdDays` is a
 * relationship that lapsed. That is the whole rule.
 *
 * Ordering is by lifetime spend descending, because the point of the list is
 * to decide who is worth a message first.
 *
 * "Valid order" is `isRevenueOrder()`'s rule — a cancelled or unpaid order is
 * neither a purchase that counts nor a sign of life — applied through the SQL
 * form of the very same domain constants.
 *
 * The aggregate lives in SQL because both the filter (how many orders, when was
 * the last one) and the ordering (how much was spent) are aggregates over the
 * order history: Prisma cannot order one model by an aggregate of a related
 * one, and doing it in JS would mean loading every order in the store to rank a
 * single page.
 */

interface CandidateRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  ordersCount: number;
  totalSpent: Prisma.Decimal | null;
  /**
   * Never null: the HAVING clause compares MAX(placedAt) against the cutoff,
   * and a NULL comparison is never true, so a customer with no valid order
   * cannot reach this row.
   */
  lastOrderAt: Date;
}

interface TotalsRow {
  total: number;
}

@Injectable()
export class LapsedCustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: LapsedCustomersQuery): Promise<LapsedCustomersResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const request = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });

    // A purchase on the first day of the window still counts as recent, so the
    // cutoff sits exactly where the "últimos N dias" window opens — the same
    // boundary the dead stock screen uses.
    const cutoff = lastCalendarDays(query.thresholdDays, store.timezone).start;
    const candidates = this.candidateSql(store.id, cutoff, query.minOrders);
    const now = new Date();

    const [rows, [totals]] = await Promise.all([
      this.prisma.$queryRaw<CandidateRow[]>`
        WITH candidate AS (${candidates})
        SELECT *
        FROM candidate
        ORDER BY "totalSpent" DESC, "lastOrderAt" ASC, "id" ASC
        LIMIT ${request.perPage}
        OFFSET ${(request.page - 1) * request.perPage}
      `,
      this.prisma.$queryRaw<TotalsRow[]>`
        WITH candidate AS (${candidates})
        SELECT COUNT(*)::int AS "total"
        FROM candidate
      `,
    ]);

    return {
      ...buildPage(
        rows.map((row) => toLapsedRow(row, now)),
        totals?.total ?? 0,
        request,
      ),
      thresholdDays: query.thresholdDays,
      minOrders: query.minOrders,
    };
  }

  /**
   * Every customer of the store with their valid-order aggregates, kept only
   * when they bought enough times and have been silent for long enough.
   *
   * The join carries the revenue rule so an unpaid or cancelled order neither
   * counts toward `minOrders` nor keeps a customer looking active. The extra
   * GROUP BY columns are redundant under Postgres' functional dependency on the
   * primary key, and are spelled out anyway so the query does not depend on it.
   */
  private candidateSql(
    storeId: string,
    cutoff: Date,
    minOrders: number,
  ): Prisma.Sql {
    return Prisma.sql`
      SELECT c."id" AS "id",
             c."name" AS "name",
             c."email" AS "email",
             c."phone" AS "phone",
             COUNT(o."id")::int AS "ordersCount",
             COALESCE(SUM(o."total"), 0) AS "totalSpent",
             MAX(o."placedAt") AS "lastOrderAt"
      FROM "customers" c
      JOIN "orders" o
        ON o."customerId" = c."id"
       AND o."storeId" = c."storeId"
       AND o."status"::text NOT IN (${EXCLUDED_ORDER_STATUSES_SQL})
       AND o."paymentStatus"::text IN (${REVENUE_PAYMENT_STATUSES_SQL})
      WHERE c."storeId" = ${storeId}
      GROUP BY c."id", c."name", c."email", c."phone"
      HAVING COUNT(o."id") >= ${minOrders}
         AND MAX(o."placedAt") < ${utcInstant(cutoff)}
    `;
  }
}

function toLapsedRow(row: CandidateRow, now: Date): LapsedCustomerRow {
  const ordersCount = row.ordersCount;
  const totalSpent = money(toNumber(row.totalSpent));

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    ordersCount,
    totalSpent,
    averageOrderValue: ordersCount > 0 ? money(totalSpent / ordersCount) : 0,
    lastOrderAt: row.lastOrderAt.toISOString(),
    daysSinceLastOrder: daysSince(row.lastOrderAt, now),
  };
}
