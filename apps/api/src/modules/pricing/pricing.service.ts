import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AdjustmentKind } from '@prisma/client';
import type { Store } from '@prisma/client';
import { isRevenueOrder, percentChange, previousPeriod } from '../../domain/ecommerce/metrics';
import {
  buildPage,
  normalizePageRequest,
  type DateRange,
  type Page,
} from '../../domain/ecommerce/types/pagination';
import {
  PRICING_DEFINITIONS,
  computeFee,
  computeProfit,
  netAdjustments,
  resolveFeeRule,
  round2,
  sumProfit,
  type CostCoverage,
  type FeeRule,
  type PaymentMethodKind,
  type ProfitBreakdown,
} from '../../domain/pricing/profit';
import {
  computeRuleCosts,
  resolveCostRules,
  type CostRule,
} from '../../domain/pricing/cost-rules';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { resolveDateRange } from '../analytics/date-range';
import { StoreScopeService } from '../stores/store-scope.service';
import { CostRulesService } from './cost-rules.service';
import {
  FeeRulesService,
  revenueOrdersWhere,
  type RevenueOrderFilters,
} from './fee-rules.service';
import type {
  ListCostsQuery,
  PricingOverviewQuery,
  ProductProfitQuery,
  ProductProfitSort,
  UpdateCostsBody,
} from './pricing.schemas';

/**
 * The HTTP surface of the profit engine.
 *
 * Every number returned from here is produced by `domain/pricing/profit.ts`.
 * This service's only jobs are to load the right rows, hand them to the engine
 * in the shape it expects, and convert Decimal to number on the way out. The
 * formula is never restated, and neither is the rule for which orders count —
 * that one belongs to `isRevenueOrder()`.
 */

// --- Response contract (mirrors apps/web/types/api.ts) ---------------------

export interface PaymentMethodSplit {
  method: PaymentMethodKind;
  orders: number;
  netRevenue: number;
  paymentFee: number;
  effectiveFeePercent: number | null;
  hasRule: boolean;
}

export interface PricingOverview {
  range: { start: string; end: string };
  previousRange: { start: string; end: string };
  current: ProfitBreakdown;
  previous: ProfitBreakdown;
  changes: {
    netRevenue: number | null;
    netProfit: number | null;
    marginPercent: number | null;
  };
  ordersMissingCost: number;
  ordersConsidered: number;
  variantsMissingCost: number;
  byPaymentMethod: PaymentMethodSplit[];
  definitions: Record<string, string>;
}

export interface ProductProfitRow {
  productId: string | null;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  unitsSold: number;
  grossRevenue: number;
  netRevenue: number;
  cogs: number;
  /**
   * Revenue minus cost of goods, and nothing else. Payment fees and partner
   * commissions are charged to the ORDER, not to a line inside it, so a product
   * row cannot honestly carry net profit — hence the name.
   */
  grossProfit: number;
  marginPercent: number | null;
  costCoverage: CostCoverage;
}

export interface CostRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  price: number;
  costPrice: number | null;
  marginPercent: number | null;
  unitsSold90d: number;
}

export interface CostsResponse extends Page<CostRow> {
  summary: { total: number; withCost: number; withoutCost: number };
}

// --- Row shapes loaded from the database ----------------------------------

const PROFIT_ORDER_SELECT = {
  id: true,
  placedAt: true,
  channel: true,
  status: true,
  paymentStatus: true,
  subtotal: true,
  discount: true,
  shipping: true,
  tax: true,
  total: true,
  gateway: true,
  paymentMethodKind: true,
  cardBrand: true,
  installments: true,
  items: {
    select: {
      quantity: true,
      unitPrice: true,
      productId: true,
      variantId: true,
      variant: { select: { costPrice: true } },
      product: { select: { categories: true } },
    },
  },
  feeOverride: true,
  commissions: { select: { amount: true, status: true } },
  adjustments: { select: { kind: true, amount: true } },
} satisfies Prisma.OrderSelect;

type ProfitOrder = Prisma.OrderGetPayload<{ select: typeof PROFIT_ORDER_SELECT }>;

const PRODUCT_ORDER_SELECT = {
  status: true,
  paymentStatus: true,
  discount: true,
  items: {
    select: {
      productId: true,
      variantId: true,
      name: true,
      variantName: true,
      sku: true,
      imageUrl: true,
      quantity: true,
      total: true,
      variant: { select: { costPrice: true } },
    },
  },
} satisfies Prisma.OrderSelect;

type ProductOrder = Prisma.OrderGetPayload<{ select: typeof PRODUCT_ORDER_SELECT }>;
type ProductOrderItem = ProductOrder['items'][number];

const COST_ROW_INCLUDE = {
  product: { select: { id: true, name: true, imageUrl: true } },
} satisfies Prisma.ProductVariantInclude;

type CostVariant = Prisma.ProductVariantGetPayload<{ include: typeof COST_ROW_INCLUDE }>;

/** An accumulator for one product (or variant) across the whole period. */
interface ProductAccumulator {
  productId: string | null;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  units: number;
  unitsWithCost: number;
  grossRevenue: number;
  discount: number;
  cogs: number;
}

/** The bulk cost screen shows a variant's recent demand, always over 90 days. */
const SALES_WINDOW = { range: '90d' } as const;

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly feeRules: FeeRulesService,
    private readonly costRules: CostRulesService,
  ) {}

  // --- Overview -------------------------------------------------------------

  async overview(query: PricingOverviewQuery): Promise<PricingOverview> {
    const store = await this.storeScope.resolve(query.storeId);
    const range = resolveDateRange(query, store.timezone);
    const previous = previousPeriod(range.start, range.end);

    const [rules, costRules] = await Promise.all([
      this.feeRules.loadForEngine(store.id),
      this.costRules.loadForEngine(store.id),
    ]);

    const [currentOrders, previousOrders, variantsMissingCost] = await Promise.all([
      this.loadProfitOrders(store.id, range, query),
      this.loadProfitOrders(store.id, previous, query),
      this.prisma.productVariant.count({
        where: { product: { storeId: store.id }, costPrice: null },
      }),
    ]);

    const current = currentOrders.map((order) => this.priceOrder(order, rules, store, costRules));
    const before = previousOrders.map((order) => this.priceOrder(order, rules, store, costRules));

    const currentTotal = sumProfit(current.map((priced) => priced.breakdown));
    const previousTotal = sumProfit(before.map((priced) => priced.breakdown));

    return {
      range: serializeRange(range),
      previousRange: serializeRange(previous),
      current: currentTotal,
      previous: previousTotal,
      changes: {
        netRevenue: percentChange(currentTotal.netRevenue, previousTotal.netRevenue),
        netProfit: percentChange(currentTotal.netProfit, previousTotal.netProfit),
        // A margin is already a percentage, so the comparison the owner can act
        // on is the difference in percentage points — not the percentage change
        // of a percentage, which reads as a much bigger swing than it is.
        marginPercent:
          currentTotal.marginPercent === null || previousTotal.marginPercent === null
            ? null
            : round2(currentTotal.marginPercent - previousTotal.marginPercent),
      },
      ordersMissingCost: current.filter(
        (priced) => priced.breakdown.costCoverage !== 'COMPLETE',
      ).length,
      ordersConsidered: current.length,
      variantsMissingCost,
      byPaymentMethod: splitByPaymentMethod(current),
      definitions: { ...PRICING_DEFINITIONS },
    };
  }

  // --- Products -------------------------------------------------------------

  async products(query: ProductProfitQuery): Promise<Page<ProductProfitRow>> {
    const store = await this.storeScope.resolve(query.storeId);
    const range = resolveDateRange(query, store.timezone);
    const request = normalizePageRequest({ page: query.page, perPage: query.perPage });

    const orders = await this.prisma.order.findMany({
      where: revenueOrdersWhere(store.id, range, query),
      select: PRODUCT_ORDER_SELECT,
    });

    const groups = new Map<string, ProductAccumulator>();

    for (const order of orders) {
      if (!isRevenueOrder(order)) continue;

      // The order-level discount is apportioned across the items pro-rata by
      // line total, so a product's net revenue is what the store actually
      // collected for it. Charging the whole discount to one line — or ignoring
      // it — would make every margin on this screen a lie. The base is the sum
      // of the line totals rather than the order subtotal so the pieces always
      // add back up to exactly the discount that was given.
      const itemsGross = order.items.reduce((sum, item) => sum + Number(item.total), 0);
      const discount = Number(order.discount);

      for (const item of order.items) {
        const lineTotal = Number(item.total);
        const share = itemsGross > 0 ? lineTotal / itemsGross : 0;
        accumulate(groups, item, query.groupBy, lineTotal, discount * share);
      }
    }

    const rows = [...groups.values()].map(toProductRow);
    sortProductRows(rows, query.sort);

    return buildPage(
      rows.slice((request.page - 1) * request.perPage, request.page * request.perPage),
      rows.length,
      request,
    );
  }

  // --- Costs ----------------------------------------------------------------

  async costs(query: ListCostsQuery): Promise<CostsResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const request = normalizePageRequest({ page: query.page, perPage: query.perPage });

    const scoped = costsWhere(store.id, query.search);
    const where: Prisma.ProductVariantWhereInput = query.missing
      ? { AND: [scoped, { costPrice: null }] }
      : scoped;

    // The summary deliberately ignores the `missing` filter — it is the counter
    // that filter is toggled FROM, so narrowing it would zero the very number
    // the operator is working through. Search still narrows it.
    const [total, withoutCost, matching, variants] = await Promise.all([
      this.prisma.productVariant.count({ where: scoped }),
      this.prisma.productVariant.count({
        where: { AND: [scoped, { costPrice: null }] },
      }),
      this.prisma.productVariant.count({ where }),
      this.prisma.productVariant.findMany({
        where,
        orderBy: [{ product: { name: 'asc' } }, { position: 'asc' }, { id: 'asc' }],
        skip: (request.page - 1) * request.perPage,
        take: request.perPage,
        include: COST_ROW_INCLUDE,
      }),
    ]);

    const sold = await this.unitsSold(
      store,
      variants.map((variant) => variant.id),
    );

    const page = buildPage(
      variants.map((variant) => toCostRow(variant, sold.get(variant.id) ?? 0)),
      matching,
      request,
    );

    return {
      ...page,
      summary: { total, withCost: total - withoutCost, withoutCost },
    };
  }

  /**
   * Cost is OUR data: no storefront models it the way we need it, so it is
   * written locally only and never pushed back to the platform.
   */
  async updateCosts(
    body: UpdateCostsBody,
    storeId?: string,
  ): Promise<{ updated: number }> {
    const store = await this.storeScope.resolve(storeId);

    // Last write wins for a repeated variant, so the count returned is the
    // number of variants actually touched.
    const edits = new Map<string, number | null>();
    for (const item of body.items) {
      edits.set(item.variantId, item.costPrice === null ? null : round2(item.costPrice));
    }

    const owned = await this.prisma.productVariant.findMany({
      where: { id: { in: [...edits.keys()] }, product: { storeId: store.id } },
      select: { id: true },
    });

    if (owned.length !== edits.size) {
      throw new BadRequestException(
        'Uma ou mais variações não pertencem a esta loja.',
      );
    }

    await this.prisma.$transaction(
      [...edits.entries()].map(([variantId, costPrice]) =>
        this.prisma.productVariant.update({
          where: { id: variantId },
          data: { costPrice },
        }),
      ),
    );
    this.logger.log(`Custos atualizados para ${edits.size} variação(ões).`);

    return { updated: edits.size };
  }

  // --- Internals ------------------------------------------------------------

  /**
   * Every order of the period with its items and commissions, in ONE query.
   * The alternative — a fee and a commission lookup per order — is the shape
   * that turns a 90-day view into thousands of round trips.
   */
  private loadProfitOrders(
    storeId: string,
    range: DateRange,
    filters: RevenueOrderFilters = {},
  ): Promise<ProfitOrder[]> {
    return this.prisma.order.findMany({
      where: revenueOrdersWhere(storeId, range, filters),
      select: PROFIT_ORDER_SELECT,
    });
  }

  /** Hands one order to the engine and keeps the fee rule that won it. */
  private priceOrder(
    order: ProfitOrder,
    rules: FeeRule[],
    store: Store,
    costRules: CostRule[],
  ): PricedOrder {
    let itemsTotal = 0;
    let itemsWithCost = 0;
    let cogs = 0;
    let ruleCosts = 0;

    for (const item of order.items) {
      itemsTotal += item.quantity;

      // Rules are resolved against the date the order was PLACED, never today:
      // a packaging cost that went up last month must not rewrite the profit of
      // a month that already closed.
      ruleCosts += computeRuleCosts(
        resolveCostRules(
          costRules,
          {
            categories: item.product?.categories ?? [],
            productId: item.productId,
            variantId: item.variantId,
          },
          order.placedAt,
          // As condicionais so podem ser avaliadas com a venda em maos: uma
          // regra "so no Pix" nao pode valer para um pedido no cartao.
          { paymentMethod: order.paymentMethodKind, channel: order.channel },
        ),
        Number(item.unitPrice),
        item.quantity,
      ).total;

      const unitCost = item.variant?.costPrice;
      // An item with an unknown cost still counts toward itemsTotal: that is
      // what makes the coverage flag say the profit shown is understated.
      if (unitCost === null || unitCost === undefined) continue;
      itemsWithCost += item.quantity;
      cogs += item.quantity * Number(unitCost);
    }

    const rule = resolveFeeRule(rules, {
      gateway: order.gateway,
      method: order.paymentMethodKind,
      cardBrand: order.cardBrand,
      installments: order.installments,
    });

    const commissions = order.commissions.reduce(
      (sum, entry) => (entry.status === 'CANCELLED' ? sum : sum + Number(entry.amount)),
      0,
    );

    return {
      method: order.paymentMethodKind,
      hasRule: rule !== null,
      breakdown: computeProfit({
        order: {
          subtotal: Number(order.subtotal),
          discount: Number(order.discount),
          shipping: Number(order.shipping),
          tax: Number(order.tax),
          total: Number(order.total),
        },
        cogs: itemsWithCost > 0 ? cogs : null,
        itemsWithCost,
        itemsTotal,
        paymentFee: computeFee(rule, Number(order.total)),
        commissions,
        adjustments: orderAdjustments(order),
        ruleCosts,
        shippingIsPassThrough: store.shippingIsPassThrough,
      }),
    };
  }

  /** One grouped query for the whole page, never one per row. */
  private async unitsSold(
    store: Store,
    variantIds: string[],
  ): Promise<Map<string, number>> {
    if (variantIds.length === 0) return new Map();

    const range = resolveDateRange(SALES_WINDOW, store.timezone);
    const rows = await this.prisma.orderItem.groupBy({
      by: ['variantId'],
      where: {
        variantId: { in: variantIds },
        // Deliberately unfiltered: this column answers "how much does this
        // variant sell", which must not change when the operator narrows the
        // profit view to one channel.
        order: revenueOrdersWhere(store.id, range),
      },
      _sum: { quantity: true },
    });

    return new Map(
      rows
        .filter((row): row is typeof row & { variantId: string } => row.variantId !== null)
        .map((row) => [row.variantId, row._sum.quantity ?? 0]),
    );
  }
}

// --- Pure helpers ----------------------------------------------------------

interface PricedOrder {
  method: PaymentMethodKind;
  hasRule: boolean;
  breakdown: ProfitBreakdown;
}

function serializeRange(range: DateRange): { start: string; end: string } {
  return { start: range.start.toISOString(), end: range.end.toISOString() };
}

/**
 * What each payment channel really costs, over the same orders the totals were
 * built from. `hasRule` is false when nothing in the price list matched a
 * single order of that method — the fee shown is zero because it is unknown,
 * not because it is free.
 */
function splitByPaymentMethod(orders: PricedOrder[]): PaymentMethodSplit[] {
  const groups = new Map<PaymentMethodKind, PaymentMethodSplit>();

  for (const order of orders) {
    const group = groups.get(order.method) ?? {
      method: order.method,
      orders: 0,
      netRevenue: 0,
      paymentFee: 0,
      effectiveFeePercent: null,
      hasRule: false,
    };

    group.orders += 1;
    group.netRevenue += order.breakdown.netRevenue;
    group.paymentFee += order.breakdown.paymentFee;
    group.hasRule = group.hasRule || order.hasRule;

    groups.set(order.method, group);
  }

  return [...groups.values()]
    .map((group) => {
      const netRevenue = round2(group.netRevenue);
      const paymentFee = round2(group.paymentFee);
      return {
        ...group,
        netRevenue,
        paymentFee,
        effectiveFeePercent:
          netRevenue === 0 ? null : round2((paymentFee / netRevenue) * 100),
      };
    })
    .sort((a, b) => b.netRevenue - a.netRevenue);
}

/** Items with no catalog link still group by their historical name. */
function groupKeyFor(item: ProductOrderItem, groupBy: 'product' | 'variant'): string {
  const product = item.productId ?? `name:${item.name}`;
  if (groupBy === 'product') return product;
  return `${product}::${item.variantId ?? `label:${item.variantName ?? ''}`}`;
}

function accumulate(
  groups: Map<string, ProductAccumulator>,
  item: ProductOrderItem,
  groupBy: 'product' | 'variant',
  lineTotal: number,
  allocatedDiscount: number,
): void {
  const key = groupKeyFor(item, groupBy);
  const group = groups.get(key) ?? {
    productId: item.productId,
    variantId: groupBy === 'variant' ? item.variantId : null,
    name: item.name,
    variantName: groupBy === 'variant' ? item.variantName : null,
    sku: item.sku,
    imageUrl: item.imageUrl,
    units: 0,
    unitsWithCost: 0,
    grossRevenue: 0,
    discount: 0,
    cogs: 0,
  };

  // The row is described by whichever sale carried the detail; a later item
  // missing an image must not erase one an earlier item had.
  group.sku = group.sku ?? item.sku;
  group.imageUrl = group.imageUrl ?? item.imageUrl;

  group.units += item.quantity;
  group.grossRevenue += lineTotal;
  group.discount += allocatedDiscount;

  const unitCost = item.variant?.costPrice;
  if (unitCost !== null && unitCost !== undefined) {
    group.unitsWithCost += item.quantity;
    group.cogs += item.quantity * Number(unitCost);
  }

  groups.set(key, group);
}

/**
 * The engine answers even here: a product line is an "order" made of its own
 * revenue and its own cost, with no fee and no commission to charge against it
 * and no freight to consider. `netProfit` of that is exactly gross profit.
 */
function toProductRow(group: ProductAccumulator): ProductProfitRow {
  const breakdown = computeProfit({
    order: {
      subtotal: group.grossRevenue,
      discount: group.discount,
      shipping: 0,
      tax: 0,
      total: group.grossRevenue - group.discount,
    },
    cogs: group.unitsWithCost > 0 ? group.cogs : null,
    itemsWithCost: group.unitsWithCost,
    itemsTotal: group.units,
    paymentFee: 0,
    commissions: 0,
    // Adjustments are recorded against the ORDER, so they are not split across
    // its products — this row reports gross profit, not net.
    adjustments: 0,
    shippingIsPassThrough: true,
  });

  return {
    productId: group.productId,
    variantId: group.variantId,
    name: group.name,
    variantName: group.variantName,
    sku: group.sku,
    imageUrl: group.imageUrl,
    unitsSold: group.units,
    grossRevenue: breakdown.grossRevenue,
    netRevenue: breakdown.netRevenue,
    cogs: breakdown.cogs,
    grossProfit: breakdown.netProfit,
    marginPercent: breakdown.marginPercent,
    costCoverage: breakdown.costCoverage,
  };
}

/** A row with no revenue has no margin, so it sorts last either way. */
function compareNullable(a: number | null, b: number | null, ascending: boolean): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return ascending ? a - b : b - a;
}

function sortProductRows(rows: ProductProfitRow[], sort: ProductProfitSort): void {
  rows.sort((a, b) => {
    const primary =
      sort === 'margin_desc'
        ? compareNullable(a.marginPercent, b.marginPercent, false)
        : sort === 'margin_asc'
          ? compareNullable(a.marginPercent, b.marginPercent, true)
          : sort === 'revenue_desc'
            ? b.netRevenue - a.netRevenue
            : sort === 'units_desc'
              ? b.unitsSold - a.unitsSold
              : b.grossProfit - a.grossProfit;

    if (primary !== 0) return primary;
    if (b.netRevenue !== a.netRevenue) return b.netRevenue - a.netRevenue;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

function costsWhere(storeId: string, search?: string): Prisma.ProductVariantWhereInput {
  const where: Prisma.ProductVariantWhereInput = { product: { storeId } };

  if (search) {
    where.OR = [
      { sku: { contains: search, mode: 'insensitive' } },
      { name: { contains: search, mode: 'insensitive' } },
      { product: { name: { contains: search, mode: 'insensitive' } } },
    ];
  }

  return where;
}

function toCostRow(variant: CostVariant, unitsSold90d: number): CostRow {
  const price = Number(variant.price);
  const costPrice = variant.costPrice === null ? null : Number(variant.costPrice);

  return {
    variantId: variant.id,
    productId: variant.product.id,
    productName: variant.product.name,
    variantName: variant.name,
    sku: variant.sku,
    imageUrl: variant.product.imageUrl,
    price,
    costPrice,
    marginPercent: unitMarginPercent(price, costPrice),
    unitsSold90d,
  };
}

/**
 * The list margin of a single unit: price against cost, with no order around it
 * to charge a fee or a commission to. Running even this through the engine is
 * what keeps the number on this screen and the number on the profit screen the
 * same arithmetic.
 */
/** Nets an order's manual adjustments; the sign convention lives in the domain. */
function orderAdjustments(order: { adjustments: { kind: AdjustmentKind; amount: Prisma.Decimal }[] }): number {
  return netAdjustments(
    order.adjustments.map((entry) => ({ kind: entry.kind, amount: Number(entry.amount) })),
  );
}

function unitMarginPercent(price: number, costPrice: number | null): number | null {
  if (costPrice === null || price <= 0) return null;

  return computeProfit({
    order: { subtotal: price, discount: 0, shipping: 0, tax: 0, total: price },
    cogs: costPrice,
    itemsWithCost: 1,
    itemsTotal: 1,
    paymentFee: 0,
    commissions: 0,
    adjustments: 0,
    shippingIsPassThrough: true,
  }).marginPercent;
}
