import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EXCLUDED_ORDER_STATUSES,
  REVENUE_PAYMENT_STATUSES,
} from '../../domain/ecommerce/metrics';
import {
  buildPage,
  normalizePageRequest,
  type Page,
  type PageRequest,
} from '../../domain/ecommerce/types/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { orderListSelect, toOrderListItem } from '../orders/orders.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  CustomerAggregateSort,
  CustomerDetail,
  CustomerListItem,
  ListCustomersQuery,
} from './customers.schemas';

/** How much of a customer's history the detail page shows. */
const CUSTOMER_ORDERS_LIMIT = 50;

const customerListSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  city: true,
  state: true,
} satisfies Prisma.CustomerSelect;

type CustomerListRow = Prisma.CustomerGetPayload<{
  select: typeof customerListSelect;
}>;

const customerDetailSelect = {
  ...customerListSelect,
  externalId: true,
  document: true,
  note: true,
  acceptsMarketing: true,
  createdAt: true,
} satisfies Prisma.CustomerSelect;

/**
 * The same rule as `isRevenueOrder()`, expressed as a Prisma filter so that the
 * database can apply it. The status lists come from metrics.ts, which stays the
 * single definition of what counts as money.
 */
const revenueOrderFilter = {
  status: { notIn: [...EXCLUDED_ORDER_STATUSES] },
  paymentStatus: { in: [...REVENUE_PAYMENT_STATUSES] },
} satisfies Prisma.OrderWhereInput;

const EXCLUDED_ORDER_STATUSES_SQL = Prisma.join([...EXCLUDED_ORDER_STATUSES]);
const REVENUE_PAYMENT_STATUSES_SQL = Prisma.join([...REVENUE_PAYMENT_STATUSES]);

/** Fixed whitelist: the only SQL below that is not a bound parameter. */
const AGGREGATE_ORDER_BY: Record<CustomerAggregateSort, Prisma.Sql> = {
  spent_desc: Prisma.sql`COALESCE(SUM(o."total"), 0) DESC`,
  orders_desc: Prisma.sql`COUNT(o."id") DESC`,
  recent: Prisma.sql`MAX(o."placedAt") DESC NULLS LAST`,
};

interface CustomerStats {
  ordersCount: number;
  totalSpent: number;
  lastOrderAt: Date | null;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: ListCustomersQuery): Promise<Page<CustomerListItem>> {
    const storeId = await this.storeScope.requireId(query.storeId);
    const pageRequest = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });
    const where = this.buildWhere(storeId, query.search);

    const { ids, total } =
      query.sort === 'name_asc'
        ? await this.pageByName(where, pageRequest)
        : await this.pageByAggregate(
            storeId,
            query.search,
            query.sort,
            pageRequest,
            where,
          );

    if (ids.length === 0) return buildPage([], total, pageRequest);

    const [customers, stats] = await Promise.all([
      this.prisma.customer.findMany({
        where: { storeId, id: { in: ids } },
        select: customerListSelect,
      }),
      this.aggregateForCustomers(storeId, ids),
    ]);

    const byId = new Map(
      customers.map((customer): [string, CustomerListRow] => [
        customer.id,
        customer,
      ]),
    );
    const items = ids
      .map((id) => byId.get(id))
      .filter((customer): customer is CustomerListRow => customer !== undefined)
      .map((customer) => toCustomerListItem(customer, stats.get(customer.id)));

    return buildPage(items, total, pageRequest);
  }

  async findOne(id: string, storeId?: string): Promise<CustomerDetail> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const customer = await this.prisma.customer.findFirst({
      where: { id, storeId: scopedStoreId },
      select: customerDetailSelect,
    });
    if (!customer) throw new NotFoundException('Cliente não encontrado.');

    const [aggregate, orders] = await Promise.all([
      this.prisma.order.aggregate({
        where: {
          storeId: scopedStoreId,
          customerId: customer.id,
          ...revenueOrderFilter,
        },
        _count: { _all: true },
        _sum: { total: true },
        _max: { placedAt: true },
        _min: { placedAt: true },
      }),
      // The history list is deliberately unfiltered: a cancelled or unpaid
      // order still belongs on the timeline, it simply does not count toward
      // the totals above.
      this.prisma.order.findMany({
        where: { storeId: scopedStoreId, customerId: customer.id },
        select: orderListSelect,
        orderBy: [{ placedAt: 'desc' }, { number: 'desc' }],
        take: CUSTOMER_ORDERS_LIMIT,
      }),
    ]);

    const stats: CustomerStats = {
      ordersCount: aggregate._count._all,
      totalSpent: Number(aggregate._sum.total ?? 0),
      lastOrderAt: aggregate._max.placedAt,
    };

    return {
      ...toCustomerListItem(customer, stats),
      externalId: customer.externalId,
      document: customer.document,
      note: customer.note,
      acceptsMarketing: customer.acceptsMarketing,
      firstOrderAt: aggregate._min.placedAt?.toISOString() ?? null,
      createdAt: customer.createdAt.toISOString(),
      orders: orders.map(toOrderListItem),
    };
  }

  /** `name_asc` sorts on a column, so Prisma can page it directly. */
  private async pageByName(
    where: Prisma.CustomerWhereInput,
    pageRequest: PageRequest,
  ): Promise<{ ids: string[]; total: number }> {
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        select: { id: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (pageRequest.page - 1) * pageRequest.perPage,
        take: pageRequest.perPage,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return { ids: rows.map((row) => row.id), total };
  }

  /**
   * `spent_desc` / `orders_desc` / `recent` order by numbers that live in
   * `orders`, not in `customers`, and Customer has no cached totals to sort on
   * by design. Prisma cannot order one model by an aggregate of a related one,
   * so the page of ids is resolved in SQL instead. Every value is a bound
   * parameter; the only literal SQL is the ORDER BY expression, taken from the
   * fixed map above. The window COUNT returns the total in the same round trip,
   * and the LEFT JOIN keeps customers who have never bought anything.
   */
  private async pageByAggregate(
    storeId: string,
    search: string | undefined,
    sort: CustomerAggregateSort,
    pageRequest: PageRequest,
    where: Prisma.CustomerWhereInput,
  ): Promise<{ ids: string[]; total: number }> {
    const term = search ? `%${search}%` : null;
    const searchFilter = term
      ? Prisma.sql`AND (c."name" ILIKE ${term} OR c."email" ILIKE ${term} OR c."phone" ILIKE ${term})`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; totalCount: number }>
    >`
      SELECT c."id" AS "id", (COUNT(*) OVER ())::int AS "totalCount"
      FROM "customers" c
      LEFT JOIN "orders" o
        ON o."customerId" = c."id"
       AND o."storeId" = c."storeId"
       AND o."status"::text NOT IN (${EXCLUDED_ORDER_STATUSES_SQL})
       AND o."paymentStatus"::text IN (${REVENUE_PAYMENT_STATUSES_SQL})
      WHERE c."storeId" = ${storeId}
      ${searchFilter}
      GROUP BY c."id"
      ORDER BY ${AGGREGATE_ORDER_BY[sort]}, c."name" ASC, c."id" ASC
      LIMIT ${pageRequest.perPage}
      OFFSET ${(pageRequest.page - 1) * pageRequest.perPage}
    `;

    if (rows.length > 0) {
      return { ids: rows.map((row) => row.id), total: rows[0].totalCount };
    }

    // Past the last page there is no row for the window count to ride on, so
    // the total still has to be asked for separately.
    return { ids: [], total: await this.prisma.customer.count({ where }) };
  }

  /**
   * One groupBy for the entire page. ordersCount / totalSpent / lastOrderAt are
   * read-time aggregates — there is no cached column that could drift — and a
   * query per customer would turn a 25-row page into 26 round trips.
   */
  private async aggregateForCustomers(
    storeId: string,
    customerIds: string[],
  ): Promise<Map<string, CustomerStats>> {
    const rows = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: {
        storeId,
        customerId: { in: customerIds },
        ...revenueOrderFilter,
      },
      _count: { _all: true },
      _sum: { total: true },
      _max: { placedAt: true },
    });

    const stats = new Map<string, CustomerStats>();
    for (const row of rows) {
      if (!row.customerId) continue;
      stats.set(row.customerId, {
        ordersCount: row._count._all,
        totalSpent: Number(row._sum.total ?? 0),
        lastOrderAt: row._max.placedAt,
      });
    }
    return stats;
  }

  private buildWhere(
    storeId: string,
    search: string | undefined,
  ): Prisma.CustomerWhereInput {
    const where: Prisma.CustomerWhereInput = { storeId };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    return where;
  }
}

function toCustomerListItem(
  customer: CustomerListRow,
  stats?: CustomerStats,
): CustomerListItem {
  const ordersCount = stats?.ordersCount ?? 0;
  const totalSpent = toMoney(stats?.totalSpent ?? 0);

  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    city: customer.city,
    state: customer.state,
    ordersCount,
    totalSpent,
    averageOrderValue: ordersCount > 0 ? toMoney(totalSpent / ordersCount) : 0,
    lastOrderAt: stats?.lastOrderAt?.toISOString() ?? null,
  };
}

/** Keeps derived money at cents precision instead of float noise. */
function toMoney(value: number): number {
  return Math.round(value * 100) / 100;
}
