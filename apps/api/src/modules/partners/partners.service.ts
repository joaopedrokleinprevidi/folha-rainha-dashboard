import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  buildPage,
  normalizePageRequest,
  type Page,
} from '../../domain/ecommerce/types/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { resolveDateRange, resolveTimezone } from '../analytics/date-range';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  CouponsService,
  money,
  revenueOrderSql,
  toNumber,
} from './coupons.service';
import type {
  BulkCommissionStatusBody,
  BulkCommissionStatusResult,
  CommissionEntryDto,
  CommissionsResponse,
  CommissionsSummary,
  CreatePartnerBody,
  ListCommissionsQuery,
  ListPartnersQuery,
  PartnerDetail,
  PartnerListItem,
  PartnerPeriod,
  PayoutRow,
  PayoutsQuery,
  UpdateCommissionBody,
  UpdatePartnerBody,
} from './partners.schemas';

/**
 * Partners, their commission ledger and the payout sheet.
 *
 * None of this exists on any storefront: the platform knows a coupon took R$20
 * off an order, and nothing else. Who the coupon belongs to, what they earn on
 * it and whether we have paid them is entirely ours, which is why it all lives
 * in the core and never touches an adapter.
 */

const ORDER_ALIAS = Prisma.raw('o');

const partnerListSelect = {
  id: true,
  name: true,
  handle: true,
  email: true,
  phone: true,
  isActive: true,
} satisfies Prisma.PartnerSelect;

type PartnerListRow = Prisma.PartnerGetPayload<{ select: typeof partnerListSelect }>;

const partnerDetailSelect = {
  ...partnerListSelect,
  document: true,
  notes: true,
  defaultCommissionPercent: true,
  createdAt: true,
} satisfies Prisma.PartnerSelect;

type PartnerDetailRow = Prisma.PartnerGetPayload<{
  select: typeof partnerDetailSelect;
}>;

const commissionEntrySelect = {
  id: true,
  orderId: true,
  couponId: true,
  partnerId: true,
  basis: true,
  basisAmount: true,
  ratePercent: true,
  amount: true,
  status: true,
  period: true,
  paidAt: true,
  note: true,
  // The audit trail: every row has to prove WHICH sale generated it.
  order: {
    select: {
      number: true,
      placedAt: true,
      total: true,
      contactName: true,
      customer: { select: { name: true } },
    },
  },
  coupon: { select: { code: true } },
  partner: { select: { name: true } },
} satisfies Prisma.CommissionEntrySelect;

type CommissionEntryRow = Prisma.CommissionEntryGetPayload<{
  select: typeof commissionEntrySelect;
}>;

interface PartnerStats {
  ordersCount: number;
  revenueGenerated: number;
  commissionPending: number;
  commissionPaid: number;
}

const NO_PARTNER_STATS: PartnerStats = {
  ordersCount: 0,
  revenueGenerated: 0,
  commissionPending: 0,
  commissionPaid: 0,
};

interface PartnerUsageRow {
  partnerId: string;
  ordersCount: number;
  revenueGenerated: number;
}

interface LedgerOrdersRow {
  key: string;
  orders: number;
  revenueGenerated: number;
}

interface PeriodTotals {
  orders: number;
  revenueGenerated: number;
  pending: number;
  approved: number;
  paid: number;
  cancelled: number;
}

function emptyTotals(): PeriodTotals {
  return {
    orders: 0,
    revenueGenerated: 0,
    pending: 0,
    approved: 0,
    paid: 0,
    cancelled: 0,
  };
}

@Injectable()
export class PartnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly coupons: CouponsService,
  ) {}

  // --- Partners ------------------------------------------------------------

  async list(query: ListPartnersQuery): Promise<Page<PartnerListItem>> {
    const storeId = await this.storeScope.requireId(query.storeId);
    const pageRequest = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });

    const where: Prisma.PartnerWhereInput = { storeId };
    if (query.active !== undefined) where.isActive = query.active;
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { handle: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.partner.findMany({
        where,
        select: partnerListSelect,
        // Whoever is still working with the store comes first.
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        skip: (pageRequest.page - 1) * pageRequest.perPage,
        take: pageRequest.perPage,
      }),
      this.prisma.partner.count({ where }),
    ]);

    if (rows.length === 0) return buildPage([], total, pageRequest);

    const ids = rows.map((row) => row.id);
    const [stats, codes] = await Promise.all([
      this.statsFor(storeId, ids),
      this.couponCodesFor(storeId, ids),
    ]);

    const items = rows.map((row) =>
      toPartnerListItem(row, codes.get(row.id) ?? [], stats.get(row.id)),
    );

    return buildPage(items, total, pageRequest);
  }

  async get(id: string, storeId?: string): Promise<PartnerDetail> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const partner = await this.prisma.partner.findFirst({
      where: { id, storeId: scopedStoreId },
      select: partnerDetailSelect,
    });
    if (!partner) throw new NotFoundException('Parceiro não encontrado.');

    const [stats, coupons, periods] = await Promise.all([
      this.statsFor(scopedStoreId, [partner.id]),
      this.coupons.listForPartner(scopedStoreId, partner.id),
      this.periodsFor(scopedStoreId, partner.id),
    ]);

    const codes = coupons.map((coupon) => coupon.code);

    return {
      ...toPartnerListItem(partner, codes, stats.get(partner.id)),
      document: partner.document,
      notes: partner.notes,
      defaultCommissionPercent:
        partner.defaultCommissionPercent === null
          ? null
          : toNumber(partner.defaultCommissionPercent),
      createdAt: partner.createdAt.toISOString(),
      coupons,
      periods,
    };
  }

  async create(body: CreatePartnerBody, storeId?: string): Promise<PartnerDetail> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const partner = await this.prisma.partner.create({
      data: {
        storeId: scopedStoreId,
        name: body.name,
        handle: body.handle ?? null,
        email: body.email ?? null,
        phone: body.phone ?? null,
        document: body.document ?? null,
        notes: body.notes ?? null,
        isActive: body.isActive ?? true,
        defaultCommissionPercent: body.defaultCommissionPercent ?? null,
      },
      select: { id: true },
    });

    return this.get(partner.id, scopedStoreId);
  }

  async update(
    id: string,
    body: UpdatePartnerBody,
    storeId?: string,
  ): Promise<PartnerDetail> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const partner = await this.prisma.partner.findFirst({
      where: { id, storeId: scopedStoreId },
      select: { id: true },
    });
    if (!partner) throw new NotFoundException('Parceiro não encontrado.');

    // Prisma leaves `undefined` fields untouched, so the patch maps straight in.
    await this.prisma.partner.update({
      where: { id: partner.id },
      data: {
        name: body.name,
        handle: body.handle,
        email: body.email,
        phone: body.phone,
        document: body.document,
        notes: body.notes,
        isActive: body.isActive,
        defaultCommissionPercent: body.defaultCommissionPercent,
      },
      select: { id: true },
    });

    return this.get(partner.id, scopedStoreId);
  }

  async remove(id: string, storeId?: string): Promise<void> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const partner = await this.prisma.partner.findFirst({
      where: { id, storeId: scopedStoreId },
      select: { id: true },
    });
    if (!partner) throw new NotFoundException('Parceiro não encontrado.');

    // A settled payout is history. Deleting the partner would cascade the
    // entries away and leave money that left the account with nothing to
    // explain it, so the operator unlinks the coupons instead.
    const [paid, owed] = await Promise.all([
      this.prisma.commissionEntry.count({
        where: { storeId: scopedStoreId, partnerId: partner.id, status: 'PAID' },
      }),
      this.prisma.commissionEntry.count({
        where: {
          storeId: scopedStoreId,
          partnerId: partner.id,
          status: { in: ['PENDING', 'APPROVED'] },
        },
      }),
    ]);

    if (paid > 0) {
      throw new ConflictException(
        'Este parceiro já tem comissões pagas e precisa continuar auditável. ' +
          'Desvincule os cupons dele ou marque-o como inativo.',
      );
    }

    // An unpaid entry is a bill the store still owes. `CommissionEntry.partner`
    // cascades, so a delete here used to erase the whole ledger at once — no
    // count on screen, no undo, and nothing left to say who was owed what.
    // Deactivating keeps the debt visible, which is why it is the way out.
    if (owed > 0) {
      throw new ConflictException(
        `Este parceiro tem ${owed} comissão(ões) em aberto, que seriam apagadas junto. ` +
          'Pague ou cancele essas comissões, ou marque o parceiro como inativo.',
      );
    }

    await this.prisma.partner.delete({ where: { id: partner.id } });
  }

  // --- Commission ledger ---------------------------------------------------

  async listCommissions(query: ListCommissionsQuery): Promise<CommissionsResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const pageRequest = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });

    const where = this.buildCommissionWhere(store.id, store.timezone, query);

    const [rows, total, buckets] = await Promise.all([
      this.prisma.commissionEntry.findMany({
        where,
        select: commissionEntrySelect,
        // Newest sale first: the ledger is read as a timeline of orders.
        orderBy: [
          { order: { placedAt: 'desc' } },
          { order: { number: 'desc' } },
          { id: 'desc' },
        ],
        skip: (pageRequest.page - 1) * pageRequest.perPage,
        take: pageRequest.perPage,
      }),
      this.prisma.commissionEntry.count({ where }),
      this.prisma.commissionEntry.groupBy({
        by: ['status'],
        where,
        _sum: { amount: true },
      }),
    ]);

    const summary: CommissionsSummary = {
      total: 0,
      pending: 0,
      approved: 0,
      paid: 0,
      cancelled: 0,
    };
    for (const bucket of buckets) {
      const amount = money(toNumber(bucket._sum.amount));
      // `total` is every matching entry, cancelled included, so the four
      // buckets always add up to it.
      summary.total = money(summary.total + amount);
      if (bucket.status === 'PENDING') summary.pending = amount;
      if (bucket.status === 'APPROVED') summary.approved = amount;
      if (bucket.status === 'PAID') summary.paid = amount;
      if (bucket.status === 'CANCELLED') summary.cancelled = amount;
    }

    return { ...buildPage(rows.map(toCommissionEntryDto), total, pageRequest), summary };
  }

  async updateCommission(
    id: string,
    body: UpdateCommissionBody,
    storeId?: string,
  ): Promise<CommissionEntryDto> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const entry = await this.prisma.commissionEntry.findFirst({
      where: { id, storeId: scopedStoreId },
      select: { id: true, status: true, paidAt: true },
    });
    if (!entry) throw new NotFoundException('Lançamento de comissão não encontrado.');

    const data: Prisma.CommissionEntryUpdateInput = { note: body.note };

    if (body.status !== undefined) {
      data.status = body.status;
      // PAID is a settlement date: stamped when the money leaves, cleared when
      // the payout is undone, and never moved on a re-save of the same status.
      data.paidAt =
        body.status === 'PAID' ? (entry.paidAt ?? new Date()) : null;
    }

    const updated = await this.prisma.commissionEntry.update({
      where: { id: entry.id },
      data,
      select: commissionEntrySelect,
    });

    return toCommissionEntryDto(updated);
  }

  /** Marks a whole partner's month — or an explicit set of entries — at once. */
  async bulkUpdateCommissionStatus(
    body: BulkCommissionStatusBody,
    storeId?: string,
  ): Promise<BulkCommissionStatusResult> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    const where: Prisma.CommissionEntryWhereInput = {
      storeId: scopedStoreId,
      // Only entries still in the expected status move, which makes a double
      // click on "pagar" a no-op instead of a second payout.
      status: body.from,
    };
    if (body.ids) where.id = { in: body.ids };
    if (body.partnerId) where.partnerId = body.partnerId;
    if (body.period) where.period = body.period;

    const result = await this.prisma.commissionEntry.updateMany({
      where,
      data: {
        status: body.to,
        paidAt: body.to === 'PAID' ? new Date() : null,
      },
    });

    return { updated: result.count };
  }

  /**
   * The payout sheet: one row per partner with entries in the period, ordered
   * by what is owed. Three grouped queries serve every row on the page.
   */
  async payouts(query: PayoutsQuery): Promise<PayoutRow[]> {
    const store = await this.storeScope.resolve(query.storeId);
    const period = query.period ?? currentPeriod(store.timezone);

    const buckets = await this.prisma.commissionEntry.groupBy({
      by: ['partnerId', 'status'],
      where: { storeId: store.id, period },
      _sum: { amount: true },
    });

    const partnerIds = [...new Set(buckets.map((bucket) => bucket.partnerId))];
    if (partnerIds.length === 0) return [];

    const [partners, orders] = await Promise.all([
      this.prisma.partner.findMany({
        where: { storeId: store.id, id: { in: partnerIds } },
        select: { id: true, name: true, handle: true },
      }),
      this.ledgerOrdersFor(store.id, { partnerIds, period }),
    ]);

    const totals = new Map<string, PeriodTotals>();
    for (const bucket of buckets) {
      const current = totals.get(bucket.partnerId) ?? emptyTotals();
      applyStatusAmount(current, bucket.status, toNumber(bucket._sum.amount));
      totals.set(bucket.partnerId, current);
    }

    const rows = partners.map((partner): PayoutRow => {
      const bucket = totals.get(partner.id) ?? emptyTotals();
      const generated = orders.get(partner.id);
      return {
        partnerId: partner.id,
        partnerName: partner.name,
        handle: partner.handle,
        period,
        orders: generated?.orders ?? 0,
        revenueGenerated: money(generated?.revenueGenerated ?? 0),
        // What the payout is about: a cancelled entry is not owed and not paid.
        commissionTotal: money(bucket.pending + bucket.approved + bucket.paid),
        pending: money(bucket.pending),
        approved: money(bucket.approved),
        paid: money(bucket.paid),
      };
    });

    return rows.sort(
      (a, b) =>
        b.commissionTotal - a.commissionTotal ||
        a.partnerName.localeCompare(b.partnerName, 'pt-BR'),
    );
  }

  // --- Aggregations --------------------------------------------------------

  /**
   * Every partner's numbers for the page in two grouped queries.
   *
   * `ordersCount` / `revenueGenerated` come from the redemptions themselves,
   * not from the ledger, so a partner still shows what they sold before a rate
   * has been set on their coupons. The DISTINCT sub-select is what keeps an
   * order using two of the same partner's coupons from being counted twice.
   */
  private async statsFor(
    storeId: string,
    partnerIds: string[],
  ): Promise<Map<string, PartnerStats>> {
    if (partnerIds.length === 0) return new Map();

    const ids = Prisma.join(partnerIds);

    const [usage, commissions] = await Promise.all([
      this.prisma.$queryRaw<PartnerUsageRow[]>(Prisma.sql`
        SELECT
          s."partnerId"                            AS "partnerId",
          COUNT(*)::int                            AS "ordersCount",
          COALESCE(SUM(s."total"), 0)::float8      AS "revenueGenerated"
        FROM (
          SELECT DISTINCT
            c."partnerId" AS "partnerId",
            o.id          AS "orderId",
            o."total"     AS "total"
          FROM order_coupons oc
          JOIN coupons c ON c.id = oc."couponId"
          JOIN orders o  ON o.id = oc."orderId"
          WHERE c."storeId" = ${storeId}
            AND c."partnerId" IN (${ids})
            AND o."storeId" = ${storeId}
            AND ${revenueOrderSql(ORDER_ALIAS)}
        ) s
        GROUP BY s."partnerId"
      `),
      this.prisma.commissionEntry.groupBy({
        by: ['partnerId', 'status'],
        where: { storeId, partnerId: { in: partnerIds } },
        _sum: { amount: true },
      }),
    ]);

    const stats = new Map<string, PartnerStats>();
    const read = (partnerId: string): PartnerStats => {
      const current = stats.get(partnerId) ?? { ...NO_PARTNER_STATS };
      stats.set(partnerId, current);
      return current;
    };

    for (const row of usage) {
      const current = read(row.partnerId);
      current.ordersCount = toNumber(row.ordersCount);
      current.revenueGenerated = money(toNumber(row.revenueGenerated));
    }

    for (const row of commissions) {
      const current = read(row.partnerId);
      const amount = money(toNumber(row._sum.amount));
      // "Pendente" is everything accrued and not settled: an approved
      // commission is still money the store owes.
      if (row.status === 'PENDING' || row.status === 'APPROVED') {
        current.commissionPending = money(current.commissionPending + amount);
      }
      if (row.status === 'PAID') current.commissionPaid = amount;
    }

    return stats;
  }

  private async couponCodesFor(
    storeId: string,
    partnerIds: string[],
  ): Promise<Map<string, string[]>> {
    const rows = await this.prisma.coupon.findMany({
      where: { storeId, partnerId: { in: partnerIds } },
      select: { code: true, partnerId: true },
      orderBy: { code: 'asc' },
    });

    const codes = new Map<string, string[]>();
    for (const row of rows) {
      if (!row.partnerId) continue;
      const list = codes.get(row.partnerId) ?? [];
      list.push(row.code);
      codes.set(row.partnerId, list);
    }
    return codes;
  }

  /** The partner's ledger folded into months, newest first. */
  private async periodsFor(
    storeId: string,
    partnerId: string,
  ): Promise<PartnerPeriod[]> {
    const [buckets, orders] = await Promise.all([
      this.prisma.commissionEntry.groupBy({
        by: ['period', 'status'],
        where: { storeId, partnerId },
        _sum: { amount: true },
      }),
      this.ledgerOrdersFor(storeId, { partnerIds: [partnerId], period: null }),
    ]);

    const totals = new Map<string, PeriodTotals>();
    for (const bucket of buckets) {
      const current = totals.get(bucket.period) ?? emptyTotals();
      applyStatusAmount(current, bucket.status, toNumber(bucket._sum.amount));
      totals.set(bucket.period, current);
    }

    return [...totals.entries()]
      .map(([period, bucket]): PartnerPeriod => {
        const generated = orders.get(period);
        return {
          period,
          orders: generated?.orders ?? 0,
          revenueGenerated: money(generated?.revenueGenerated ?? 0),
          commissionTotal: money(bucket.pending + bucket.approved + bucket.paid),
          pending: money(bucket.pending),
          approved: money(bucket.approved),
          paid: money(bucket.paid),
        };
      })
      .sort((a, b) => b.period.localeCompare(a.period));
  }

  /**
   * Orders behind the ledger, keyed by partner (payout sheet) or by period
   * (partner detail). One order can carry two coupons of the same partner and
   * therefore two entries, so the pairs are deduplicated before being summed.
   */
  private async ledgerOrdersFor(
    storeId: string,
    scope: { partnerIds: string[]; period: string | null },
  ): Promise<Map<string, { orders: number; revenueGenerated: number }>> {
    if (scope.partnerIds.length === 0) return new Map();

    const groupKey = scope.period === null ? 'period' : 'partnerId';
    const key = Prisma.raw(`"${groupKey}"`);
    const periodFilter =
      scope.period === null ? Prisma.empty : Prisma.sql`AND ce."period" = ${scope.period}`;

    const rows = await this.prisma.$queryRaw<LedgerOrdersRow[]>(Prisma.sql`
      SELECT
        d.${key}                              AS "key",
        COUNT(*)::int                         AS "orders",
        COALESCE(SUM(d."total"), 0)::float8   AS "revenueGenerated"
      FROM (
        SELECT DISTINCT
          ce."partnerId" AS "partnerId",
          ce."period"    AS "period",
          ce."orderId"   AS "orderId",
          o."total"      AS "total"
        FROM commission_entries ce
        JOIN orders o ON o.id = ce."orderId"
        WHERE ce."storeId" = ${storeId}
          AND ce."partnerId" IN (${Prisma.join(scope.partnerIds)})
          ${periodFilter}
      ) d
      GROUP BY d.${key}
    `);

    return new Map(
      rows.map((row) => [
        row.key,
        {
          orders: toNumber(row.orders),
          revenueGenerated: toNumber(row.revenueGenerated),
        },
      ]),
    );
  }

  private buildCommissionWhere(
    storeId: string,
    timezone: string | null,
    query: ListCommissionsQuery,
  ): Prisma.CommissionEntryWhereInput {
    const where: Prisma.CommissionEntryWhereInput = { storeId };

    if (query.partnerId) where.partnerId = query.partnerId;
    if (query.couponId) where.couponId = query.couponId;
    if (query.period) where.period = query.period;
    if (query.status) where.status = query.status;

    const placedAt = resolveOrderWindow(query.from, query.to, timezone);
    if (placedAt) where.order = { placedAt };

    return where;
  }
}

/**
 * `from`/`to` filter on the order's day in the STORE's timezone. Asking
 * `resolveDateRange` for a single-day custom range is what keeps that boundary
 * logic in the one file that owns it.
 */
function resolveOrderWindow(
  from: string | undefined,
  to: string | undefined,
  timezone: string | null,
): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;

  const filter: Prisma.DateTimeFilter = {};
  if (from) {
    filter.gte = resolveDateRange({ range: 'custom', from, to: from }, timezone).start;
  }
  if (to) {
    filter.lt = resolveDateRange({ range: 'custom', from: to, to }, timezone).end;
  }
  return filter;
}

/** The current payout bucket, read off a clock in the store's timezone. */
function currentPeriod(timezone: string | null, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: resolveTimezone(timezone),
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);

  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${read('year')}-${read('month')}`;
}

function applyStatusAmount(
  totals: PeriodTotals,
  status: CommissionEntryRow['status'],
  amount: number,
): void {
  if (status === 'PENDING') totals.pending += amount;
  if (status === 'APPROVED') totals.approved += amount;
  if (status === 'PAID') totals.paid += amount;
  if (status === 'CANCELLED') totals.cancelled += amount;
}

function toPartnerListItem(
  partner: PartnerListRow | PartnerDetailRow,
  couponCodes: string[],
  stats?: PartnerStats,
): PartnerListItem {
  return {
    id: partner.id,
    name: partner.name,
    handle: partner.handle,
    email: partner.email,
    phone: partner.phone,
    isActive: partner.isActive,
    couponCodes,
    ordersCount: stats?.ordersCount ?? 0,
    revenueGenerated: stats?.revenueGenerated ?? 0,
    commissionPending: stats?.commissionPending ?? 0,
    commissionPaid: stats?.commissionPaid ?? 0,
  };
}

function toCommissionEntryDto(entry: CommissionEntryRow): CommissionEntryDto {
  return {
    id: entry.id,
    orderId: entry.orderId,
    orderNumber: entry.order.number,
    orderPlacedAt: entry.order.placedAt.toISOString(),
    orderTotal: toNumber(entry.order.total),
    customerName: entry.order.customer?.name ?? entry.order.contactName ?? null,
    couponId: entry.couponId,
    couponCode: entry.coupon.code,
    partnerId: entry.partnerId,
    partnerName: entry.partner.name,
    basis: entry.basis,
    basisAmount: toNumber(entry.basisAmount),
    ratePercent: toNumber(entry.ratePercent),
    amount: toNumber(entry.amount),
    status: entry.status,
    period: entry.period,
    paidAt: entry.paidAt?.toISOString() ?? null,
    note: entry.note,
  };
}
