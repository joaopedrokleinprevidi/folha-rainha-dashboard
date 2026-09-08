import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  OrderChannel,
  OrderSource,
  OrderStatus as DbOrderStatus,
  PaymentFeeRule as DbPaymentFeeRule,
  PaymentStatus as DbPaymentStatus,
} from '@prisma/client';
import { ORDER_STATUSES } from '../../domain/ecommerce/entities';
import {
  EXCLUDED_ORDER_STATUSES,
  REVENUE_PAYMENT_STATUSES,
  isRevenueOrder,
} from '../../domain/ecommerce/metrics';
import type { DateRange } from '../../domain/ecommerce/types/pagination';
import {
  resolveFeeRule,
  type FeeRule,
  type PaymentMethodKind,
} from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { resolveDateRange } from '../analytics/date-range';
import { StoreScopeService } from '../stores/store-scope.service';
import type { CreateFeeRuleBody, UpdateFeeRuleBody } from './pricing.schemas';

/**
 * The acquirer's price list, which no storefront API exposes.
 *
 * A fee rule is OURS: the platform knows the customer paid R$ 200 in 3x on a
 * Visa, and nothing else. What the processor kept out of that is knowledge only
 * the operator has, so it is typed in here and matched to orders by the engine
 * in `domain/pricing/profit.ts` — never by a second copy of the matching rules.
 */

export interface PaymentFeeRuleDto {
  id: string;
  label: string;
  gateway: string | null;
  method: PaymentMethodKind;
  cardBrand: string | null;
  installmentsMin: number | null;
  installmentsMax: number | null;
  percentFee: number;
  fixedFee: number;
  priority: number;
  isActive: boolean;
  notes: string | null;
  matchedOrders90d: number;
}

/**
 * The SQL-side form of `isRevenueOrder()`: "not cancelled" and "paid or
 * partially paid", taken straight from the domain constants so there is
 * nothing here to keep in sync by hand. A predicate cannot run inside a WHERE
 * clause; these two sets are the closest honest translation of it.
 *
 * It lives in this file rather than in `pricing.service.ts` because this is the
 * module's leaf: PricingService imports it, and importing back the other way
 * would close a cycle.
 */
export const VALID_ORDER_STATUSES = ORDER_STATUSES.filter(
  (status) => !EXCLUDED_ORDER_STATUSES.includes(status),
) as DbOrderStatus[];

export const VALID_PAYMENT_STATUSES = [
  ...REVENUE_PAYMENT_STATUSES,
] as DbPaymentStatus[];

/**
 * The dimensions the pricing screens slice by. All optional; an absent one
 * means "every value", never an empty result.
 */
export interface RevenueOrderFilters {
  /** Where the sale happened. Only manual entries carry a channel. */
  channel?: OrderChannel;
  /** PLATFORM (synced) or MANUAL (typed in here). */
  source?: OrderSource;
  paymentMethod?: PaymentMethodKind;
  /** Matches orders holding at least one item of a product in this category. */
  category?: string;
}

export function revenueOrdersWhere(
  storeId: string,
  range: DateRange,
  filters: RevenueOrderFilters = {},
): Prisma.OrderWhereInput {
  return {
    storeId,
    placedAt: { gte: range.start, lt: range.end },
    status: { in: VALID_ORDER_STATUSES },
    paymentStatus: { in: VALID_PAYMENT_STATUSES },
    ...(filters.channel ? { channel: filters.channel } : {}),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.paymentMethod ? { paymentMethodKind: filters.paymentMethod } : {}),
    // An order counts as "in a category" when any of its lines is, which is
    // what an operator means when they ask how camisetas performed.
    ...(filters.category
      ? { items: { some: { product: { categories: { has: filters.category } } } } }
      : {}),
  };
}

/** How far back "is this rule actually being used?" looks. */
const MATCH_WINDOW = { range: '90d' } as const;

/**
 * A starting price list for a Brazilian store. Every number is a market
 * average, not a contract: the label says so and the notes say so, because a
 * fee the operator never confirmed is the fastest way to a wrong profit number.
 *
 * "Crédito à vista" deliberately carries no instalment bounds, so it is also
 * the catch-all for card orders whose instalment count the platform did not
 * report — the parcelado rules are more specific and win whenever it is known.
 */
const BRAZIL_SEED: ReadonlyArray<
  Omit<Prisma.PaymentFeeRuleCreateManyInput, 'storeId'>
> = [
  {
    label: 'Pix — estimativa, confirme com seu adquirente',
    method: 'PIX',
    percentFee: 0.99,
    fixedFee: 0,
    priority: 0,
    notes:
      'Estimativa de mercado: 0,99% sobre o valor pago. Confira a taxa real no seu extrato e edite aqui.',
  },
  {
    label: 'Débito — estimativa, confirme com seu adquirente',
    method: 'DEBIT_CARD',
    percentFee: 1.99,
    fixedFee: 0,
    priority: 0,
    notes:
      'Estimativa de mercado: 1,99% sobre o valor pago. Confira a taxa real no seu extrato e edite aqui.',
  },
  {
    label: 'Crédito à vista — estimativa, confirme com seu adquirente',
    method: 'CREDIT_CARD',
    percentFee: 3.99,
    fixedFee: 0.39,
    priority: 0,
    notes:
      'Estimativa de mercado: 3,99% + R$ 0,39 por transação. Também vale para pedidos no crédito em que a plataforma não informou o número de parcelas. Confira a taxa real no seu extrato e edite aqui.',
  },
  {
    label: 'Crédito parcelado 2 a 6x — estimativa, confirme com seu adquirente',
    method: 'CREDIT_CARD',
    installmentsMin: 2,
    installmentsMax: 6,
    percentFee: 4.59,
    fixedFee: 0,
    priority: 0,
    notes:
      'Estimativa de mercado: 4,59% sobre o valor pago. Confira a taxa real no seu extrato e edite aqui.',
  },
  {
    label: 'Crédito parcelado 7 a 12x — estimativa, confirme com seu adquirente',
    method: 'CREDIT_CARD',
    installmentsMin: 7,
    installmentsMax: 12,
    percentFee: 5.29,
    fixedFee: 0,
    priority: 0,
    notes:
      'Estimativa de mercado: 5,29% sobre o valor pago. Confira a taxa real no seu extrato e edite aqui.',
  },
  {
    label: 'Boleto — estimativa, confirme com seu adquirente',
    method: 'BOLETO',
    percentFee: 0,
    fixedFee: 3.49,
    priority: 0,
    notes:
      'Estimativa de mercado: R$ 3,49 fixos por boleto compensado. Confira a taxa real no seu extrato e edite aqui.',
  },
];

/** Most important first: the operator's override, then the widest nets last. */
const RULE_ORDER: Prisma.PaymentFeeRuleOrderByWithRelationInput[] = [
  { priority: 'desc' },
  { method: 'asc' },
  { installmentsMin: { sort: 'asc', nulls: 'first' } },
  { label: 'asc' },
];

@Injectable()
export class FeeRulesService {
  private readonly logger = new Logger(FeeRulesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  // --- Routes --------------------------------------------------------------

  async list(storeId?: string): Promise<PaymentFeeRuleDto[]> {
    const store = await this.storeScope.resolve(storeId);
    const rules = await this.loadRules(store.id);
    const matches = await this.countMatches(store.id, store.timezone, rules);

    return rules.map((rule) => toDto(rule, matches));
  }

  async create(body: CreateFeeRuleBody, storeId?: string): Promise<PaymentFeeRuleDto> {
    const store = await this.storeScope.resolve(storeId);

    const created = await this.prisma.paymentFeeRule.create({
      data: { storeId: store.id, ...body },
    });
    this.logger.log(`Regra de taxa criada: ${created.label}`);

    return this.describe(store.id, store.timezone, created);
  }

  async update(
    id: string,
    body: UpdateFeeRuleBody,
    storeId?: string,
  ): Promise<PaymentFeeRuleDto> {
    const store = await this.storeScope.resolve(storeId);
    await this.requireRule(store.id, id);

    const updated = await this.prisma.paymentFeeRule.update({
      where: { id },
      data: body,
    });

    return this.describe(store.id, store.timezone, updated);
  }

  async remove(id: string, storeId?: string): Promise<void> {
    const store = await this.storeScope.resolve(storeId);
    await this.requireRule(store.id, id);

    await this.prisma.paymentFeeRule.delete({ where: { id } });
    this.logger.log(`Regra de taxa removida: ${id}`);
  }

  /** Idempotent by design: a store that already priced its fees is left alone. */
  async seedBrazil(storeId?: string): Promise<PaymentFeeRuleDto[]> {
    const store = await this.storeScope.resolve(storeId);
    const existing = await this.prisma.paymentFeeRule.count({
      where: { storeId: store.id },
    });

    if (existing === 0) {
      await this.prisma.paymentFeeRule.createMany({
        data: BRAZIL_SEED.map((rule) => ({ ...rule, storeId: store.id })),
      });
      this.logger.log(
        `Regras de taxa padrão (Brasil) criadas para a loja ${store.id}.`,
      );
    }

    return this.list(store.id);
  }

  // --- Shared with PricingService -------------------------------------------

  /**
   * The rules in the engine's own shape. Inactive rules are included because
   * `resolveFeeRule` is what decides they do not apply — that judgement stays
   * in one place.
   */
  async loadForEngine(storeId: string): Promise<FeeRule[]> {
    return (await this.loadRules(storeId)).map(toEngineRule);
  }

  // --- Internals ------------------------------------------------------------

  private loadRules(storeId: string): Promise<DbPaymentFeeRule[]> {
    return this.prisma.paymentFeeRule.findMany({
      where: { storeId },
      orderBy: RULE_ORDER,
    });
  }

  private async requireRule(storeId: string, id: string): Promise<void> {
    const found = await this.prisma.paymentFeeRule.findFirst({
      where: { id, storeId },
      select: { id: true },
    });
    if (!found) throw new NotFoundException('Regra de taxa não encontrada.');
  }

  /** One rule's DTO still needs the whole set, since matching is competitive. */
  private async describe(
    storeId: string,
    timezone: string,
    rule: DbPaymentFeeRule,
  ): Promise<PaymentFeeRuleDto> {
    const rules = await this.loadRules(storeId);
    const matches = await this.countMatches(storeId, timezone, rules);
    return toDto(rule, matches);
  }

  /**
   * How many of the last 90 days' valid orders each rule actually won.
   *
   * One pass over the orders, not one query per rule: the winner of an order is
   * decided once by `resolveFeeRule`, exactly as the profit engine decides it,
   * so the counter can never disagree with the money.
   */
  private async countMatches(
    storeId: string,
    timezone: string,
    rules: DbPaymentFeeRule[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (rules.length === 0) return counts;

    const range = resolveDateRange(MATCH_WINDOW, timezone);
    const orders = await this.prisma.order.findMany({
      where: revenueOrdersWhere(storeId, range),
      select: {
        status: true,
        paymentStatus: true,
        gateway: true,
        paymentMethodKind: true,
        cardBrand: true,
        installments: true,
      },
    });

    const engineRules = rules.map(toEngineRule);

    for (const order of orders) {
      if (!isRevenueOrder(order)) continue;

      const rule = resolveFeeRule(engineRules, {
        gateway: order.gateway,
        method: order.paymentMethodKind,
        cardBrand: order.cardBrand,
        installments: order.installments,
      });
      if (!rule) continue;

      counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
    }

    return counts;
  }
}

// --- Pure helpers ----------------------------------------------------------

export function toEngineRule(rule: DbPaymentFeeRule): FeeRule {
  return {
    id: rule.id,
    gateway: rule.gateway,
    method: rule.method,
    cardBrand: rule.cardBrand,
    installmentsMin: rule.installmentsMin,
    installmentsMax: rule.installmentsMax,
    percentFee: Number(rule.percentFee),
    fixedFee: Number(rule.fixedFee),
    priority: rule.priority,
    isActive: rule.isActive,
  };
}

function toDto(
  rule: DbPaymentFeeRule,
  matches: Map<string, number>,
): PaymentFeeRuleDto {
  return {
    ...toEngineRule(rule),
    label: rule.label,
    notes: rule.notes,
    matchedOrders90d: matches.get(rule.id) ?? 0,
  };
}
