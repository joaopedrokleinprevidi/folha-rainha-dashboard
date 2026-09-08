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
} from '../../domain/ecommerce/types/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { CommissionEngineService } from '../commissions/commission-engine.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  CouponDto,
  ListCouponsQuery,
  UpdateCouponBody,
} from './partners.schemas';

/**
 * Coupons as the dashboard uses them.
 *
 * The coupon itself is synced from whatever platform the store runs on — every
 * one of them has coupons. Its partner, its commission basis and its rate are
 * ours, exist in no storefront API, and are therefore never pushed back out.
 */

/** The `isRevenueOrder()` rule as a Prisma filter, so the database applies it. */
export const revenueOrderFilter = {
  status: { notIn: [...EXCLUDED_ORDER_STATUSES] },
  paymentStatus: { in: [...REVENUE_PAYMENT_STATUSES] },
} satisfies Prisma.OrderWhereInput;

const EXCLUDED_ORDER_STATUSES_SQL = Prisma.join([...EXCLUDED_ORDER_STATUSES]);
const REVENUE_PAYMENT_STATUSES_SQL = Prisma.join([...REVENUE_PAYMENT_STATUSES]);

/** The same rule again, for the joins Prisma's groupBy cannot express. */
export function revenueOrderSql(alias: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`${alias}."status"::text NOT IN (${EXCLUDED_ORDER_STATUSES_SQL})
    AND ${alias}."paymentStatus"::text IN (${REVENUE_PAYMENT_STATUSES_SQL})`;
}

/** Commission that is still worth money: a cancelled entry owes nothing. */
export const ACCRUED_COMMISSION_STATUSES = [
  'PENDING',
  'APPROVED',
  'PAID',
] as const;

export function toNumber(
  value: Prisma.Decimal | number | bigint | string | null | undefined,
): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'bigint') return Number(value);
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Money is reais with two decimals; float sums must not leak 0.30000000004. */
export function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export const couponSelect = {
  id: true,
  externalId: true,
  code: true,
  type: true,
  value: true,
  isValid: true,
  maxUses: true,
  platformUsedCount: true,
  startsAt: true,
  endsAt: true,
  minPrice: true,
  partnerId: true,
  commissionBasis: true,
  commissionPercent: true,
  partner: { select: { name: true } },
} satisfies Prisma.CouponSelect;

type CouponRow = Prisma.CouponGetPayload<{ select: typeof couponSelect }>;

interface CouponStats {
  ordersCount: number;
  revenueGenerated: number;
  discountGiven: number;
  commissionAccrued: number;
}

interface CouponUsageRow {
  couponId: string;
  ordersCount: number;
  revenueGenerated: number;
  discountGiven: number;
}

const NO_USAGE: CouponStats = {
  ordersCount: 0,
  revenueGenerated: 0,
  discountGiven: 0,
  commissionAccrued: 0,
};

@Injectable()
export class CouponsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly commissionEngine: CommissionEngineService,
  ) {}

  async list(query: ListCouponsQuery): Promise<Page<CouponDto>> {
    const storeId = await this.storeScope.requireId(query.storeId);
    const pageRequest = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });

    const where = this.buildWhere(storeId, query);

    const [rows, total] = await Promise.all([
      this.prisma.coupon.findMany({
        where,
        select: couponSelect,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        skip: (pageRequest.page - 1) * pageRequest.perPage,
        take: pageRequest.perPage,
      }),
      this.prisma.coupon.count({ where }),
    ]);

    return buildPage(await this.decorate(storeId, rows), total, pageRequest);
  }

  /** The coupons of one partner, already carrying their usage numbers. */
  async listForPartner(storeId: string, partnerId: string): Promise<CouponDto[]> {
    const rows = await this.prisma.coupon.findMany({
      where: { storeId, partnerId },
      select: couponSelect,
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    return this.decorate(storeId, rows);
  }

  async update(
    id: string,
    body: UpdateCouponBody,
    storeId?: string,
  ): Promise<CouponDto> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const coupon = await this.prisma.coupon.findFirst({
      where: { id, storeId: scopedStoreId },
      select: { id: true, commissionPercent: true },
    });
    if (!coupon) throw new NotFoundException('Cupom não encontrado.');

    const data: Prisma.CouponUpdateInput = {};

    if (body.commissionBasis !== undefined) {
      data.commissionBasis = body.commissionBasis;
    }
    if (body.commissionPercent !== undefined) {
      data.commissionPercent = body.commissionPercent;
    }

    if (body.partnerId !== undefined) {
      if (body.partnerId === null) {
        data.partner = { disconnect: true };
      } else {
        const partner = await this.prisma.partner.findFirst({
          where: { id: body.partnerId, storeId: scopedStoreId },
          select: { id: true, defaultCommissionPercent: true },
        });
        if (!partner) throw new NotFoundException('Parceiro não encontrado.');
        data.partner = { connect: { id: partner.id } };

        // Attaching a partner to a coupon that pays nothing yet would leave a
        // silently free coupon, so the partner's default rate fills the gap.
        // An explicit rate in this same request always wins.
        if (
          body.commissionPercent === undefined &&
          coupon.commissionPercent === null &&
          partner.defaultCommissionPercent !== null
        ) {
          data.commissionPercent = partner.defaultCommissionPercent;
        }
      }
    }

    const updated = await this.prisma.coupon.update({
      where: { id: coupon.id },
      data,
      select: couponSelect,
    });

    // The ledger is derived from the rate, so it has to move with it: without
    // this the screen would show a new rate over yesterday's commissions.
    await this.commissionEngine.recalculateForCoupon(updated.id);

    const [dto] = await this.decorate(scopedStoreId, [updated]);
    return dto;
  }

  /**
   * Turns coupon rows into DTOs, resolving every usage number for the whole
   * page in two grouped queries — one over the redemptions, one over the
   * ledger. A query per coupon would turn a 25-row page into 51 round trips.
   */
  private async decorate(
    storeId: string,
    rows: CouponRow[],
  ): Promise<CouponDto[]> {
    if (rows.length === 0) return [];

    const stats = await this.statsFor(
      storeId,
      rows.map((row) => row.id),
    );

    return rows.map((row) => toCouponDto(row, stats.get(row.id) ?? NO_USAGE));
  }

  private async statsFor(
    storeId: string,
    couponIds: string[],
  ): Promise<Map<string, CouponStats>> {
    const ids = Prisma.join(couponIds);
    const orderAlias = Prisma.raw('o');

    const [usage, commissions] = await Promise.all([
      this.prisma.$queryRaw<CouponUsageRow[]>(Prisma.sql`
        SELECT
          oc."couponId"                                  AS "couponId",
          COUNT(*)::int                                  AS "ordersCount",
          COALESCE(SUM(o."total"), 0)::float8            AS "revenueGenerated",
          COALESCE(SUM(oc."discountAmount"), 0)::float8  AS "discountGiven"
        FROM order_coupons oc
        JOIN orders o ON o.id = oc."orderId"
        WHERE oc."couponId" IN (${ids})
          AND o."storeId" = ${storeId}
          AND ${revenueOrderSql(orderAlias)}
        GROUP BY oc."couponId"
      `),
      this.prisma.commissionEntry.groupBy({
        by: ['couponId'],
        where: {
          storeId,
          couponId: { in: couponIds },
          status: { in: [...ACCRUED_COMMISSION_STATUSES] },
        },
        _sum: { amount: true },
      }),
    ]);

    const stats = new Map<string, CouponStats>();

    for (const row of usage) {
      stats.set(row.couponId, {
        ordersCount: toNumber(row.ordersCount),
        revenueGenerated: money(toNumber(row.revenueGenerated)),
        discountGiven: money(toNumber(row.discountGiven)),
        commissionAccrued: 0,
      });
    }

    for (const row of commissions) {
      const current = stats.get(row.couponId) ?? { ...NO_USAGE };
      current.commissionAccrued = money(toNumber(row._sum.amount));
      stats.set(row.couponId, current);
    }

    return stats;
  }

  private buildWhere(
    storeId: string,
    query: ListCouponsQuery,
  ): Prisma.CouponWhereInput {
    const where: Prisma.CouponWhereInput = { storeId };

    if (query.partnerId) where.partnerId = query.partnerId;

    // "Pays something" is both halves: a rate with nobody to pay it, or a
    // partner on a zero rate, still generates no commission.
    if (query.withCommission === true) {
      if (!query.partnerId) where.partnerId = { not: null };
      where.commissionPercent = { gt: 0 };
    }

    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { partner: { name: { contains: query.search, mode: 'insensitive' } } },
      ];
    }

    return where;
  }
}

export function toCouponDto(coupon: CouponRow, stats: CouponStats): CouponDto {
  return {
    id: coupon.id,
    externalId: coupon.externalId,
    code: coupon.code,
    type: coupon.type,
    value: toNumber(coupon.value),
    isValid: coupon.isValid,
    maxUses: coupon.maxUses,
    platformUsedCount: coupon.platformUsedCount,
    startsAt: coupon.startsAt?.toISOString() ?? null,
    endsAt: coupon.endsAt?.toISOString() ?? null,
    minPrice: coupon.minPrice === null ? null : toNumber(coupon.minPrice),
    partnerId: coupon.partnerId,
    partnerName: coupon.partner?.name ?? null,
    commissionBasis: coupon.commissionBasis,
    commissionPercent:
      coupon.commissionPercent === null ? null : toNumber(coupon.commissionPercent),
    ordersCount: stats.ordersCount,
    revenueGenerated: stats.revenueGenerated,
    discountGiven: stats.discountGiven,
    commissionAccrued: stats.commissionAccrued,
  };
}
