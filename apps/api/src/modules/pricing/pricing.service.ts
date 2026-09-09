import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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
  type OrderChannel,
} from '../../domain/pricing/cost-rules';
import {
  parseDiscounts,
  sheetScenarios,
  toComposition,
} from '../../domain/pricing/price-sheet';
import {
  marginAt,
  suggestPrice,
  type PriceComposition,
  type PriceOutcome,
  type PriceScenario,
} from '../../domain/pricing/suggested-price';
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
  PriceSheetQuery,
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

/**
 * Um produto e suas variações, que é como a fila de custos é trabalhada.
 *
 * O agregado do produto existe para a linha fechada do accordion — o operador
 * decide se abre olhando para ele. Por isso `marginPercent` é null enquanto
 * QUALQUER variação estiver sem custo: uma margem calculada sobre parte das
 * peças é um número certo que engana, e o painel inteiro perde crédito quando
 * o operador descobre.
 */
export interface ProductCostGroup {
  productId: string;
  productName: string;
  imageUrl: string | null;
  categories: string[];
  priceMin: number;
  priceMax: number;
  variantCount: number;
  variantsWithoutCost: number;
  /** Null enquanto houver variação sem custo. */
  marginPercent: number | null;
  unitsSold90d: number;
  variants: CostRow[];
}

export interface CostsResponse extends Page<ProductCostGroup> {
  summary: { total: number; withCost: number; withoutCost: number };
}

/** Uma parcela do custo, com nome, para a ficha poder MOSTRAR de onde vem. */
export interface PriceSheetComponent {
  label: string;
  basis: 'PER_UNIT' | 'PERCENT_OF_PRICE';
  /** Reais por peça, ou pontos percentuais do preço. */
  value: number;
  /** Quanto isso dá em reais no preço de hoje. */
  amount: number;
  scope: 'STORE' | 'CATEGORY' | 'PRODUCT' | 'VARIANT';
  /** True quando a regra só existe em certos meios de pagamento ou canais. */
  conditional: boolean;
}

export interface PriceSheetScenario {
  key: string;
  label: string;
  paymentMethod: PaymentMethodKind;
  installments: number | null;
  discountPercent: number;
  commissionPercent: number;
  feePercent: number;
  feeFixed: number;
  /** False quando não há regra de taxa cadastrada: a taxa entra como zero. */
  hasFeeRule: boolean;
  components: PriceSheetComponent[];
  composition: PriceComposition;
  /** O que sobra vendendo pelo preço que está na etiqueta hoje. */
  current: PriceOutcome;
  /** A etiqueta que entrega a margem alvo. Null quando não existe preço possível. */
  suggestedPrice: number | null;
  suggested: PriceOutcome | null;
}

export interface PriceSheet {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  categories: string[];
  /** O preço de hoje. É o ponto de comparação de tudo na ficha. */
  price: number;
  costPrice: number | null;
  targetMarginPercent: number;
  channel: OrderChannel | null;
  scenarios: PriceSheetScenario[];
  definitions: Record<string, string>;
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

/** A fila de custos pagina por PRODUTO: 25 produtos e ~90 variacoes por pagina. */
const PRODUCTS_PER_COST_PAGE = 25;

/** The bulk cost screen shows a variant's recent demand, always over 90 days. */
const SALES_WINDOW = { range: '90d' } as const;

const PRICE_SHEET_DEFINITIONS: Record<string, string> = {
  recebido: 'Preço menos o desconto dado no checkout. É o que de fato entra na loja.',
  taxa: 'O que o meio de pagamento retém do recebido, pela regra de taxa cadastrada.',
  custoPeca: 'O custo da variação, digitado na fila de custos.',
  componentes:
    'Custos com nome (impressão, embalagem, marketing) que valem por regra e aparecem separados.',
  margem:
    'Sobra dividida pelo RECEBIDO, nunca pelo custo. Margem de 60% quer dizer que 60 centavos de cada real que entrou ficaram.',
  precoSugerido:
    'A etiqueta que entrega a margem alvo neste cenário, já resolvendo a circularidade de taxa e custo percentual incidirem sobre o próprio preço.',
};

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

  /**
   * A fila de custos, agrupada por PRODUTO.
   *
   * A paginação conta produtos, não variações, e é o que torna o accordion
   * possível: paginar por variação parte um produto ao meio na virada de
   * página, e o mesmo produto apareceria em dois cards, cada um com um
   * agregado que não é verdade.
   *
   * Pela mesma razão, `missing` filtra o GRUPO e não a linha
   * (`variants: { some: { costPrice: null } }`): trazer só as variações sem
   * custo abriria o accordion com 3 de 4 e o total do produto mentiria por
   * omissão. O filtro escolhe QUAIS produtos aparecem; dentro dele, aparecem
   * todas as variações.
   */
  async costs(query: ListCostsQuery): Promise<CostsResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const request = normalizePageRequest({
      page: query.page,
      perPage: query.perPage ?? PRODUCTS_PER_COST_PAGE,
    });

    const scopedVariants = costsWhere(store.id, query.search);
    const productWhere = costsProductWhere(store.id, query.search, query.missing);

    // O resumo ignora o filtro `missing` de propósito: ele é o contador de onde
    // esse filtro é ligado, então estreitá-lo zeraria justamente o número que o
    // operador está trabalhando. A busca continua estreitando.
    const [total, withoutCost, matching, products] = await Promise.all([
      this.prisma.productVariant.count({ where: scopedVariants }),
      this.prisma.productVariant.count({
        where: { AND: [scopedVariants, { costPrice: null }] },
      }),
      this.prisma.product.count({ where: productWhere }),
      this.prisma.product.findMany({
        where: productWhere,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (request.page - 1) * request.perPage,
        take: request.perPage,
        select: {
          id: true,
          name: true,
          imageUrl: true,
          // `categories` existe aqui porque uma regra de custo de CATEGORIA não
          // pode ser resolvida sem ela — a tela precisa saber a que categorias o
          // produto pertence para dizer quais regras já incidem sobre ele.
          categories: true,
          variants: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            include: COST_ROW_INCLUDE,
          },
        },
      }),
    ]);

    const sold = await this.unitsSold(
      store,
      products.flatMap((product) => product.variants.map((variant) => variant.id)),
    );

    const page = buildPage(
      products.map((product) => toCostGroup(product, sold)),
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

  // --- Ficha de preço -------------------------------------------------------

  /**
   * Quanto cobrar por esta variação, e o que sobra em cada forma de pagamento.
   *
   * O resto deste serviço responde "quanto eu lucrei". Aqui a pergunta é a
   * outra, a que se faz ANTES de vender. A resposta muda por cenário e não por
   * uma questão de apresentação: uma regra de custo condicionada ao Pix não
   * existe na venda de cartão, então a composição é recalculada em cada um.
   *
   * Uma diferença honesta em relação ao motor de lucro: aqui um custo percentual
   * incide sobre o RECEBIDO (preço menos desconto), e no fechamento do pedido ele
   * incide sobre o preço do item. Sem desconto os dois dão o mesmo número, que é
   * o caso comum; com desconto, esta tela é a que responde "sobre o que eu
   * realmente recebi".
   */
  async priceSheet(query: PriceSheetQuery): Promise<PriceSheet> {
    const store = await this.storeScope.resolve(query.storeId);

    const variant = await this.prisma.productVariant.findFirst({
      where: { id: query.variantId, product: { storeId: store.id } },
      include: {
        product: { select: { id: true, name: true, imageUrl: true, categories: true } },
      },
    });
    if (!variant) throw new NotFoundException('Variação não encontrada nesta loja.');

    const [feeRules, costRules] = await Promise.all([
      this.feeRules.loadForEngine(store.id),
      this.costRules.loadForEngine(store.id),
    ]);

    const price = Number(variant.price);
    const costPrice = variant.costPrice === null ? null : Number(variant.costPrice);
    const channel = query.channel ?? null;
    const discounts = parseDiscounts(query.discounts);

    const target = {
      categories: variant.product.categories,
      productId: variant.product.id,
      variantId: variant.id,
    };

    // Hoje, não "desde sempre": uma regra que só começa amanhã não pode entrar
    // numa decisão de preço tomada agora.
    const today = new Date();

    const scenarios = sheetScenarios(feeRules).map((shape) => {
      const feeRule = resolveFeeRule(feeRules, {
        gateway: null,
        method: shape.paymentMethod,
        cardBrand: null,
        installments: shape.installments,
      });

      const rules = resolveCostRules(costRules, target, today, {
        paymentMethod: shape.paymentMethod,
        channel,
      });

      const composition = toComposition(costPrice, rules);
      const scenario: PriceScenario = {
        label: shape.label,
        discountPercent: discounts.get(shape.paymentMethod) ?? 0,
        feePercent: feeRule?.percentFee ?? 0,
        feeFixed: feeRule?.fixedFee ?? 0,
        commissionPercent: query.commissionPercent,
      };

      const current = marginAt(price, composition, scenario);
      const suggestedPrice = suggestPrice(composition, scenario, query.targetMargin);

      return {
        key: shape.key,
        label: shape.label,
        paymentMethod: shape.paymentMethod,
        installments: shape.installments,
        discountPercent: scenario.discountPercent,
        commissionPercent: scenario.commissionPercent,
        feePercent: scenario.feePercent,
        feeFixed: scenario.feeFixed,
        hasFeeRule: feeRule !== null,
        components: rules.map((rule) => toSheetComponent(rule, current.received)),
        composition,
        current,
        suggestedPrice,
        suggested:
          suggestedPrice === null ? null : marginAt(suggestedPrice, composition, scenario),
      } satisfies PriceSheetScenario;
    });

    return {
      variantId: variant.id,
      productId: variant.product.id,
      productName: variant.product.name,
      variantName: variant.name,
      sku: variant.sku,
      imageUrl: variant.product.imageUrl,
      categories: variant.product.categories,
      price,
      costPrice,
      targetMarginPercent: query.targetMargin,
      channel,
      scenarios,
      definitions: PRICE_SHEET_DEFINITIONS,
    };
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

/**
 * Quais PRODUTOS entram na página.
 *
 * `missing` casa o produto que tem ao menos uma variação sem custo, e o grupo
 * volta inteiro — a fila de trabalho é "produtos que ainda faltam", e dentro de
 * cada um o operador vê todas as peças, inclusive as já preenchidas.
 */
function costsProductWhere(
  storeId: string,
  search?: string,
  missing?: boolean,
): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { storeId };

  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { variants: { some: { sku: { contains: search, mode: 'insensitive' } } } },
      { variants: { some: { name: { contains: search, mode: 'insensitive' } } } },
    ];
  }

  if (missing) where.variants = { some: { costPrice: null } };

  return where;
}

/** O produto e suas variações, com o agregado que a linha fechada mostra. */
function toCostGroup(
  product: {
    id: string;
    name: string;
    imageUrl: string | null;
    categories: string[];
    variants: CostVariant[];
  },
  sold: Map<string, number>,
): ProductCostGroup {
  const variants = product.variants.map((variant) =>
    toCostRow(variant, sold.get(variant.id) ?? 0),
  );

  const prices = variants.map((variant) => variant.price);
  const withoutCost = variants.filter((variant) => variant.costPrice === null).length;

  // Margem só quando TODA peça tem custo. Média sobre parte delas seria um
  // número exato e mentiroso.
  const complete = withoutCost === 0 && variants.length > 0;
  const revenue = variants.reduce((sum, variant) => sum + variant.price, 0);
  const cost = variants.reduce((sum, variant) => sum + (variant.costPrice ?? 0), 0);

  return {
    productId: product.id,
    productName: product.name,
    imageUrl: product.imageUrl,
    categories: product.categories,
    priceMin: prices.length ? round2(Math.min(...prices)) : 0,
    priceMax: prices.length ? round2(Math.max(...prices)) : 0,
    variantCount: variants.length,
    variantsWithoutCost: withoutCost,
    marginPercent: complete ? unitMarginPercent(revenue, cost) : null,
    unitsSold90d: variants.reduce((sum, variant) => sum + variant.unitsSold90d, 0),
    variants,
  };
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

/** Nets an order's manual adjustments; the sign convention lives in the domain. */
function orderAdjustments(order: { adjustments: { kind: AdjustmentKind; amount: Prisma.Decimal }[] }): number {
  return netAdjustments(
    order.adjustments.map((entry) => ({ kind: entry.kind, amount: Number(entry.amount) })),
  );
}

/**
 * The list margin of a single unit: price against cost, with no order around it
 * to charge a fee or a commission to. Running even this through the engine is
 * what keeps the number on this screen and the number on the profit screen the
 * same arithmetic.
 */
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

// --- Ficha de preço --------------------------------------------------------

/** Uma regra vista como linha da ficha, já valorizada sobre o que entrou. */
function toSheetComponent(rule: CostRule, received: number): PriceSheetComponent {
  return {
    label: rule.label,
    basis: rule.basis,
    value: rule.value,
    amount:
      rule.basis === 'PER_UNIT' ? round2(rule.value) : round2((received * rule.value) / 100),
    scope: rule.scope,
    conditional: rule.paymentMethods.length > 0 || rule.channels.length > 0,
  };
}
