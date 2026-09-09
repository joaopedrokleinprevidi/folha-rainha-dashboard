import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type {
  CostRule as DbCostRule,
  OrderChannel,
  PaymentMethodKind,
  Prisma,
} from '@prisma/client';
import type { CostRule } from '../../domain/pricing/cost-rules';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type { CostRuleDto, CreateCostRuleBody, UpdateCostRuleBody } from './pricing.schemas';

/**
 * Costs declared once instead of typed into three hundred variants.
 *
 * `costPrice` is one opaque number per variation — it cannot say "shirt = 18 of
 * fabric + 7 of print + 2 of packaging", and it knows nothing about categories,
 * so packaging going up means reopening every row by hand. A rule says it once,
 * at the level it is actually true, and every sale of that thing carries it.
 *
 * The rules themselves are OURS: no platform models them, and none of this ever
 * leaves for a storefront.
 */
@Injectable()
export class CostRulesService {
  private readonly logger = new Logger(CostRulesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(storeId?: string): Promise<CostRuleDto[]> {
    const store = await this.storeScope.resolve(storeId);
    const rows = await this.prisma.costRule.findMany({
      where: { storeId: store.id },
      orderBy: [{ label: 'asc' }, { scope: 'desc' }, { priority: 'desc' }],
    });

    return rows.map(toDto);
  }

  /** Every active rule of the store, in the shape the pure functions want. */
  async loadForEngine(storeId: string): Promise<CostRule[]> {
    const rows = await this.prisma.costRule.findMany({
      where: { storeId, isActive: true },
    });
    return rows.map(toEngineRule);
  }

  async create(body: CreateCostRuleBody): Promise<CostRuleDto> {
    const store = await this.storeScope.resolve(body.storeId);
    await this.assertTargetExists(store.id, body);

    const row = await this.prisma.costRule.create({
      data: {
        storeId: store.id,
        label: body.label,
        scope: body.scope,
        categoryName: body.scope === 'CATEGORY' ? (body.categoryName ?? null) : null,
        productId: body.scope === 'PRODUCT' ? (body.productId ?? null) : null,
        variantId: body.scope === 'VARIANT' ? (body.variantId ?? null) : null,
        basis: body.basis,
        value: body.value,
        // HOJE, não "desde sempre".
        //
        // As regras são resolvidas contra a data do PEDIDO, nunca contra hoje —
        // é o que impede uma embalagem que encareceu de reescrever um mês que já
        // fechou. Mas com `startsOn` nulo não existe limite inferior, então toda
        // regra criada pelo painel valia retroativamente para sempre: seis
        // linhas cadastradas hoje mudariam o lucro de todos os meses passados,
        // inclusive os números que o operador acabou de conferir.
        //
        // Retroagir continua possível, e passa a ser escolha explícita: basta
        // enviar uma data anterior.
        startsOn: body.startsOn ?? new Date(),
        endsOn: body.endsOn ?? null,
        paymentMethods: (body.paymentMethods ?? []) as PaymentMethodKind[],
        channels: (body.channels ?? []) as OrderChannel[],
        priority: body.priority,
        notes: body.notes ?? null,
      },
    });

    this.logger.log(`Regra de custo "${body.label}" criada (${body.scope}).`);
    return toDto(row);
  }

  async update(id: string, body: UpdateCostRuleBody): Promise<CostRuleDto> {
    const store = await this.storeScope.resolve(body.storeId);
    const existing = await this.prisma.costRule.findFirst({
      where: { id, storeId: store.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Regra de custo não encontrada.');

    const data: Prisma.CostRuleUpdateInput = {};
    if (body.label !== undefined) data.label = body.label;
    if (body.value !== undefined) data.value = body.value;
    if (body.priority !== undefined) data.priority = body.priority;
    if (body.isActive !== undefined) data.isActive = body.isActive;
    if (body.notes !== undefined) data.notes = body.notes;
    // Closing a rule is how a value CHANGES: the old one ends and a new one
    // begins, so a month that already closed keeps the number it closed with.
    if (body.endsOn !== undefined) data.endsOn = body.endsOn;

    return toDto(await this.prisma.costRule.update({ where: { id }, data }));
  }

  async remove(id: string, storeId?: string): Promise<void> {
    const store = await this.storeScope.resolve(storeId);
    const existing = await this.prisma.costRule.findFirst({
      where: { id, storeId: store.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Regra de custo não encontrada.');

    await this.prisma.costRule.delete({ where: { id: existing.id } });
  }

  /** The categories the catalog actually uses, for the scope picker. */
  async categories(storeId?: string): Promise<string[]> {
    const store = await this.storeScope.resolve(storeId);
    const rows = await this.prisma.product.findMany({
      where: { storeId: store.id },
      select: { categories: true },
    });

    return [...new Set(rows.flatMap((row) => row.categories))].sort((a, b) =>
      a.localeCompare(b, 'pt-BR'),
    );
  }

  /**
   * A rule aimed at nothing is a rule that silently never applies, which is
   * worse than an error: the operator sees it listed and believes the cost is
   * being counted.
   */
  private async assertTargetExists(
    storeId: string,
    body: CreateCostRuleBody,
  ): Promise<void> {
    if (body.scope === 'PRODUCT') {
      const found = await this.prisma.product.count({
        where: { id: body.productId, storeId },
      });
      if (!found) throw new BadRequestException('Produto não encontrado nesta loja.');
    }

    if (body.scope === 'VARIANT') {
      const found = await this.prisma.productVariant.count({
        where: { id: body.variantId, product: { storeId } },
      });
      if (!found) throw new BadRequestException('Variação não encontrada nesta loja.');
    }

    if (body.scope === 'CATEGORY') {
      const found = await this.prisma.product.count({
        where: { storeId, categories: { has: body.categoryName as string } },
      });
      if (!found) {
        throw new BadRequestException(
          `Nenhum produto está na categoria "${body.categoryName}". A regra nunca seria aplicada.`,
        );
      }
    }
  }
}

function toEngineRule(row: DbCostRule): CostRule {
  return {
    id: row.id,
    label: row.label,
    scope: row.scope,
    categoryName: row.categoryName,
    productId: row.productId,
    variantId: row.variantId,
    basis: row.basis,
    value: Number(row.value),
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    priority: row.priority,
    isActive: row.isActive,
    paymentMethods: row.paymentMethods,
    channels: row.channels,
  };
}

function toDto(row: DbCostRule): CostRuleDto {
  return {
    ...toEngineRule(row),
    startsOn: row.startsOn ? row.startsOn.toISOString() : null,
    endsOn: row.endsOn ? row.endsOn.toISOString() : null,
    notes: row.notes,
  };
}
