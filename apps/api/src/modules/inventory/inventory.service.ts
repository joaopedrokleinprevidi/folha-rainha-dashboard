import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Store } from '@prisma/client';
import {
  resolveStockLevel,
  type ProductStatus,
  type StockLevel,
} from '../../domain/ecommerce/entities';
import {
  buildPage,
  normalizePageRequest,
} from '../../domain/ecommerce/types/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  PlatformWriter,
  pickPrevious,
  type WriteActor,
} from '../integrations/platform-writer.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type { ListInventoryQuery } from './inventory.schemas';

/**
 * Inventory is a READ MODEL projected from ProductVariant. There is no
 * inventory table: stock lives on the variant, and mirroring it would create a
 * second source of truth for the same number.
 *
 * Shapes mirror `apps/web/types/api.ts` field for field.
 */
export interface InventoryRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  price: number;
  costPrice: number | null;
  stock: number | null;
  stockManaged: boolean;
  level: StockLevel;
  status: ProductStatus;
  /**
   * Present only on a write that reached the platform but could not be read
   * back. The storefront WAS changed; the panel may be stale until the next
   * sync. Absent on every read.
   */
  warning?: string;
}

export interface InventorySummary {
  outOfStock: number;
  lowStock: number;
  inStock: number;
  untracked: number;
  totalUnits: number;
  stockValueAtCost: number;
  stockValueAtPrice: number;
}

export interface InventoryResponse {
  items: InventoryRow[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  summary: InventorySummary;
  lowStockThreshold: number;
}

const ROW_INCLUDE = {
  product: {
    select: { id: true, name: true, imageUrl: true, status: true },
  },
} satisfies Prisma.ProductVariantInclude;

type InventoryVariant = Prisma.ProductVariantGetPayload<{
  include: typeof ROW_INCLUDE;
}>;

interface ValuationRow {
  stock: number | null;
  stockManaged: boolean;
  price: Prisma.Decimal;
  costPrice: Prisma.Decimal | null;
}

/**
 * A ordem depende da pergunta, e a tela tem duas.
 *
 * Com um nível escolhido nas abas, a pergunta é "o que resolver primeiro", e a
 * resposta é o mais crítico no topo: menos unidades antes.
 *
 * Sem filtro, a pergunta é outra — a própria descrição da tela diz "ajuste as
 * quantidades por variação" — e abrir pelo mais crítico produzia o pior
 * mal-entendido possível: a página 1 era inteira de estoque zero, e o dono da
 * loja concluiu que não tinha estoque nenhum, com 1.732 unidades na prateleira e
 * o total impresso em letra grande logo acima da tabela. As abas de nível, com a
 * contagem em cada uma, deixam a fila de faltas a um clique — não é preciso que
 * ela ocupe a porta de entrada.
 *
 * Em ambos os casos, variações com estoque controlado vêm primeiro, para que uma
 * linha sem controle nunca empurre uma falta de verdade para a página 2.
 */
const ORDER_BY_LEVEL: Prisma.ProductVariantOrderByWithRelationInput[] = [
  { stockManaged: 'desc' },
  { stock: { sort: 'asc', nulls: 'last' } },
  { product: { name: 'asc' } },
  { position: 'asc' },
  { id: 'asc' },
];

const ORDER_UNFILTERED: Prisma.ProductVariantOrderByWithRelationInput[] = [
  { stockManaged: 'desc' },
  { stock: { sort: 'desc', nulls: 'last' } },
  { product: { name: 'asc' } },
  { position: 'asc' },
  { id: 'asc' },
];

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly platform: PlatformWriter,
  ) {}

  async list(query: ListInventoryQuery): Promise<InventoryResponse> {
    const store = await this.storeScope.resolve(query.storeId);
    const request = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });
    const threshold = store.lowStockThreshold;

    const scoped = this.buildWhere(store, query.search);
    const where: Prisma.ProductVariantWhereInput = query.level
      ? { AND: [scoped, levelFilter(query.level, threshold)] }
      : scoped;

    const [total, variants, valuation] = await Promise.all([
      this.prisma.productVariant.count({ where }),
      this.prisma.productVariant.findMany({
        where,
        orderBy: query.level ? ORDER_BY_LEVEL : ORDER_UNFILTERED,
        skip: (request.page - 1) * request.perPage,
        take: request.perPage,
        include: ROW_INCLUDE,
      }),
      // The summary intentionally ignores the level filter: it is the overview
      // the level chips are selected FROM, so it would be useless if picking
      // "sem estoque" zeroed the other three counters. Search still narrows it.
      this.prisma.productVariant.findMany({
        where: scoped,
        select: {
          stock: true,
          stockManaged: true,
          price: true,
          costPrice: true,
        },
      }),
    ]);

    const page = buildPage(
      variants.map((variant) => toRow(variant, threshold)),
      total,
      request,
    );

    return {
      ...page,
      summary: summarise(valuation, threshold),
      lowStockThreshold: threshold,
    };
  }

  /**
   * Adjusts a variant's stock, propagating it to the source platform first.
   * `PlatformWriter` keeps this module platform-agnostic: it resolves whichever
   * adapter the store was connected with, and does nothing at all when the
   * store has no live connection.
   */
  async updateStock(
    variantId: string,
    stock: number,
    storeId?: string,
    actor?: WriteActor,
  ): Promise<InventoryRow> {
    const store = await this.storeScope.resolve(storeId);
    const existing = await this.prisma.productVariant.findFirst({
      where: { id: variantId, product: { storeId: store.id } },
      select: {
        id: true,
        externalId: true,
        // Read for the outbound ledger: the number the shelf held before this.
        stock: true,
        product: { select: { externalId: true } },
      },
    });
    if (!existing) throw new NotFoundException('Variação não encontrada.');

    // Push before saving: the store is the source of truth for stock, and a
    // rejected push must not leave a number here that the storefront does not
    // have. No-op while the store has no live connection.
    const outcome = await this.platform.pushVariant(
      store.id,
      existing.product.externalId,
      existing.externalId,
      { stock },
      {
        userId: actor?.userId ?? null,
        previousValues: pickPrevious(existing, ['stock']),
      },
    );

    const variant = await this.prisma.productVariant.update({
      where: { id: variantId },
      data: { stock },
      include: ROW_INCLUDE,
    });
    this.logger.log(`Estoque da variação ${variantId} ajustado para ${stock}`);

    return { ...toRow(variant, store.lowStockThreshold), warning: outcome.warning };
  }

  private buildWhere(
    store: Store,
    search?: string,
  ): Prisma.ProductVariantWhereInput {
    const where: Prisma.ProductVariantWhereInput = {
      product: { storeId: store.id },
    };

    if (search) {
      where.OR = [
        { sku: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { product: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    return where;
  }
}

// --- Pure helpers ----------------------------------------------------------

function toRow(variant: InventoryVariant, threshold: number): InventoryRow {
  return {
    variantId: variant.id,
    productId: variant.product.id,
    productName: variant.product.name,
    variantName: variant.name,
    sku: variant.sku,
    imageUrl: variant.product.imageUrl,
    price: Number(variant.price),
    costPrice: variant.costPrice === null ? null : Number(variant.costPrice),
    stock: variant.stock,
    stockManaged: variant.stockManaged,
    level: resolveStockLevel(variant.stock, variant.stockManaged, threshold),
    status: variant.product.status,
  };
}

/** The SQL counterpart of `resolveStockLevel`, applied to a single variant. */
function levelFilter(
  level: StockLevel,
  threshold: number,
): Prisma.ProductVariantWhereInput {
  switch (level) {
    case 'OUT_OF_STOCK':
      return { stockManaged: true, stock: { lte: 0 } };
    case 'LOW_STOCK':
      return { stockManaged: true, stock: { gt: 0, lte: threshold } };
    case 'IN_STOCK':
      return { stockManaged: true, stock: { gt: threshold } };
    case 'UNTRACKED':
    default:
      return { OR: [{ stockManaged: false }, { stock: null }] };
  }
}

/**
 * Counts and valuation are computed in JS from the same `resolveStockLevel`
 * the rows use, so a row and the summary can never classify a variant
 * differently. Negative stock (an oversold variant) is worth zero rather than
 * negative money.
 */
function summarise(rows: ValuationRow[], threshold: number): InventorySummary {
  const summary: InventorySummary = {
    outOfStock: 0,
    lowStock: 0,
    inStock: 0,
    untracked: 0,
    totalUnits: 0,
    stockValueAtCost: 0,
    stockValueAtPrice: 0,
  };

  for (const row of rows) {
    const level = resolveStockLevel(row.stock, row.stockManaged, threshold);

    if (level === 'OUT_OF_STOCK') summary.outOfStock += 1;
    else if (level === 'LOW_STOCK') summary.lowStock += 1;
    else if (level === 'IN_STOCK') summary.inStock += 1;
    else summary.untracked += 1;

    if (level === 'UNTRACKED') continue;

    const units = Math.max(0, row.stock ?? 0);
    summary.totalUnits += units;
    summary.stockValueAtPrice += units * Number(row.price);
    if (row.costPrice !== null) {
      summary.stockValueAtCost += units * Number(row.costPrice);
    }
  }

  summary.stockValueAtCost = round2(summary.stockValueAtCost);
  summary.stockValueAtPrice = round2(summary.stockValueAtPrice);
  return summary;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
