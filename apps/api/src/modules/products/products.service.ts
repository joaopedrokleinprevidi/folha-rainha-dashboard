import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Product, ProductVariant, Store } from '@prisma/client';
import {
  resolveStockLevel,
  type ProductStatus,
  type StockLevel,
} from '../../domain/ecommerce/entities';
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
import {
  PlatformWriter,
  pickPrevious,
  type WriteActor,
} from '../integrations/platform-writer.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  ListProductsQuery,
  ProductSort,
  UpdateProductBody,
  UpdateVariantBody,
} from './products.schemas';

/**
 * Response shapes. These mirror `apps/web/types/api.ts` field for field — that
 * file is the contract, this is its server-side half.
 */
export interface ProductVariantDto {
  id: string;
  externalId: string;
  name: string | null;
  sku: string | null;
  barcode: string | null;
  price: number;
  compareAtPrice: number | null;
  costPrice: number | null;
  stock: number | null;
  stockManaged: boolean;
  level: StockLevel;
  attributes: Record<string, string> | null;
  position: number;
}

export interface ProductListItem {
  id: string;
  externalId: string;
  name: string;
  status: ProductStatus;
  imageUrl: string | null;
  brand: string | null;
  categories: string[];
  sku: string | null;
  priceMin: number;
  priceMax: number;
  totalStock: number | null;
  variantCount: number;
  lowestStockLevel: StockLevel;
  /**
   * How many variants sit at each end of the scale. `lowestStockLevel` is the
   * worst level across the variants, so on its own it contradicts `totalStock`
   * (one sold-out size makes a product with 141 units read "Sem estoque").
   * These counts say how much of the product the worst level actually covers.
   */
  outOfStockVariants: number;
  lowStockVariants: number;
  updatedAt: string;
}

export interface ProductDetail extends ProductListItem {
  description: string | null;
  handle: string | null;
  tags: string[];
  images: string[];
  variants: ProductVariantDto[];
  externalCreatedAt: string | null;
  externalUpdatedAt: string | null;
  createdAt: string;
  performance: {
    unitsSold: number;
    revenue: number;
  };
  /**
   * Present only on a write that reached the platform but could not be read
   * back. The edit WAS applied to the storefront; the panel may be showing a
   * stale aggregate until the next sync. Absent on every read.
   */
  warning?: string;
}

type ProductWithVariants = Product & { variants: ProductVariant[] };

/** Worst level wins when a product's variants disagree. */
const LEVEL_SEVERITY: Record<StockLevel, number> = {
  UNTRACKED: 0,
  IN_STOCK: 1,
  LOW_STOCK: 2,
  OUT_OF_STOCK: 3,
};

const VARIANT_ORDER: Prisma.ProductVariantOrderByWithRelationInput[] = [
  { position: 'asc' },
  { createdAt: 'asc' },
];

const LIST_ORDER: Record<
  Exclude<ProductSort, 'price_asc' | 'price_desc'>,
  Prisma.ProductOrderByWithRelationInput[]
> = {
  name_asc: [{ name: 'asc' }, { id: 'asc' }],
  name_desc: [{ name: 'desc' }, { id: 'asc' }],
  updated_desc: [{ updatedAt: 'desc' }, { id: 'asc' }],
};

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly platform: PlatformWriter,
  ) {}

  async list(query: ListProductsQuery): Promise<Page<ProductListItem>> {
    const store = await this.storeScope.resolve(query.storeId);
    const request = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });
    const where = this.buildWhere(store, query);

    if (query.sort === 'price_asc' || query.sort === 'price_desc') {
      return this.listByPrice(store, where, request, query.sort);
    }

    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy: LIST_ORDER[query.sort],
        skip: (request.page - 1) * request.perPage,
        take: request.perPage,
        include: { variants: { orderBy: VARIANT_ORDER } },
      }),
    ]);

    return buildPage(
      products.map((product) =>
        this.toListItem(product, store.lowStockThreshold),
      ),
      total,
      request,
    );
  }

  async get(id: string, storeId?: string): Promise<ProductDetail> {
    const store = await this.storeScope.resolve(storeId);
    return this.detail(store, id);
  }

  /**
   * The platform is the source of truth, so the change is pushed there FIRST
   * and only written locally once it has been accepted. If we saved locally
   * first, a rejected push would leave the dashboard showing a value the store
   * does not have, and the next sync would silently undo it.
   *
   * `PlatformWriter` is a no-op for a store with no live connection, which is
   * what keeps the seeded demo store editable.
   */
  async update(
    id: string,
    body: UpdateProductBody,
    storeId?: string,
    actor?: WriteActor,
  ): Promise<ProductDetail> {
    const store = await this.storeScope.resolve(storeId);
    const existing = await this.prisma.product.findFirst({
      where: { id, storeId: store.id },
      // name/description/status are read so the outbound ledger can record what
      // the fields held BEFORE the write. Without that, "put it back" is guesswork.
      select: {
        id: true,
        externalId: true,
        name: true,
        description: true,
        status: true,
      },
    });
    if (!existing) throw new NotFoundException('Produto não encontrado.');

    const data: Prisma.ProductUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.description !== undefined) data.description = body.description;
    if (body.status !== undefined) data.status = body.status;

    let warning: string | undefined;

    if (Object.keys(data).length > 0) {
      const outcome = await this.platform.pushProduct(
        store.id,
        existing.externalId,
        {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        },
        {
          userId: actor?.userId ?? null,
          previousValues: pickPrevious(existing, Object.keys(data)),
        },
      );
      warning = outcome.warning;

      await this.prisma.product.update({ where: { id }, data });
      this.logger.log(
        `Produto ${id} atualizado (${Object.keys(data).join(', ')})`,
      );
    }

    return { ...(await this.detail(store, id)), warning };
  }

  /** Same push-then-save rule as `update`. */
  async updateVariant(
    productId: string,
    variantId: string,
    body: UpdateVariantBody,
    storeId?: string,
    actor?: WriteActor,
  ): Promise<ProductDetail> {
    const store = await this.storeScope.resolve(storeId);
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId, product: { storeId: store.id } },
      select: {
        id: true,
        externalId: true,
        // Read for the outbound ledger: these are the values the platform held
        // before the write, and the only basis for undoing a wrong one.
        price: true,
        compareAtPrice: true,
        costPrice: true,
        stock: true,
        sku: true,
        product: { select: { externalId: true } },
      },
    });
    if (!variant) throw new NotFoundException('Variação não encontrada.');

    const data: Prisma.ProductVariantUpdateInput = {};
    if (body.price !== undefined) data.price = body.price;
    if (body.compareAtPrice !== undefined) {
      data.compareAtPrice = body.compareAtPrice;
    }
    if (body.costPrice !== undefined) data.costPrice = body.costPrice;
    if (body.stock !== undefined) data.stock = body.stock;
    if (body.sku !== undefined) data.sku = body.sku;

    let warning: string | undefined;

    if (Object.keys(data).length > 0) {
      const outcome = await this.platform.pushVariant(
        store.id,
        variant.product.externalId,
        variant.externalId,
        {
          ...(body.price !== undefined ? { price: body.price } : {}),
          ...(body.compareAtPrice !== undefined
            ? { compareAtPrice: body.compareAtPrice }
            : {}),
          ...(body.stock !== undefined ? { stock: body.stock } : {}),
          ...(body.sku !== undefined ? { sku: body.sku } : {}),
        },
        {
          userId: actor?.userId ?? null,
          previousValues: pickPrevious(variant, Object.keys(data)),
        },
      );
      warning = outcome.warning;

      await this.prisma.productVariant.update({ where: { id: variantId }, data });
      this.logger.log(
        `Variação ${variantId} atualizada (${Object.keys(data).join(', ')})`,
      );
    }

    return { ...(await this.detail(store, productId)), warning };
  }

  // --- Internals -----------------------------------------------------------

  private async detail(store: Store, id: string): Promise<ProductDetail> {
    const product = await this.prisma.product.findFirst({
      where: { id, storeId: store.id },
      include: { variants: { orderBy: VARIANT_ORDER } },
    });
    if (!product) throw new NotFoundException('Produto não encontrado.');

    const performance = await this.performance(store.id, product.id);
    const threshold = store.lowStockThreshold;

    return {
      ...this.toListItem(product, threshold),
      description: product.description,
      handle: product.handle,
      tags: product.tags,
      images: product.images,
      variants: product.variants.map((variant) =>
        toVariantDto(variant, threshold),
      ),
      externalCreatedAt: toIso(product.externalCreatedAt),
      externalUpdatedAt: toIso(product.externalUpdatedAt),
      createdAt: product.createdAt.toISOString(),
      performance,
    };
  }

  /**
   * Units and revenue for a product across every order that counts as revenue.
   * The definition of "counts" is not restated here: it comes from the metrics
   * module so the product page and the analytics page can never disagree.
   */
  private async performance(
    storeId: string,
    productId: string,
  ): Promise<{ unitsSold: number; revenue: number }> {
    const aggregate = await this.prisma.orderItem.aggregate({
      where: {
        productId,
        order: {
          storeId,
          status: { notIn: [...EXCLUDED_ORDER_STATUSES] },
          paymentStatus: { in: [...REVENUE_PAYMENT_STATUSES] },
        },
      },
      _sum: { quantity: true, total: true },
    });

    return {
      unitsSold: aggregate._sum.quantity ?? 0,
      revenue: Number(aggregate._sum.total ?? 0),
    };
  }

  private buildWhere(
    store: Store,
    query: ListProductsQuery,
  ): Prisma.ProductWhereInput {
    const where: Prisma.ProductWhereInput = { storeId: store.id };

    if (query.status) where.status = query.status;

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        {
          variants: {
            some: { sku: { contains: query.search, mode: 'insensitive' } },
          },
        },
      ];
    }

    if (query.stock) {
      where.AND = stockLevelFilter(query.stock, store.lowStockThreshold);
    }

    return where;
  }

  /**
   * Price ordering has no column to sort on — priceMin/priceMax are derived
   * from the variants on purpose. So the matching ids are ranked by an
   * aggregate first (two narrow queries), and only the requested page is
   * hydrated with its variants.
   */
  private async listByPrice(
    store: Store,
    where: Prisma.ProductWhereInput,
    request: PageRequest,
    sort: 'price_asc' | 'price_desc',
  ): Promise<Page<ProductListItem>> {
    const matches = await this.prisma.product.findMany({
      where,
      select: { id: true },
    });
    if (matches.length === 0) {
      return buildPage<ProductListItem>([], 0, request);
    }

    const ids = matches.map((match) => match.id);
    const grouped = await this.prisma.productVariant.groupBy({
      by: ['productId'],
      where: { productId: { in: ids } },
      _min: { price: true },
      _max: { price: true },
    });

    const sortKey = new Map<string, number>();
    for (const row of grouped) {
      const value = sort === 'price_asc' ? row._min.price : row._max.price;
      sortKey.set(row.productId, value === null ? 0 : Number(value));
    }

    const ranked = [...ids].sort((a, b) => {
      const left = sortKey.get(a) ?? 0;
      const right = sortKey.get(b) ?? 0;
      if (left === right) return a.localeCompare(b);
      return sort === 'price_asc' ? left - right : right - left;
    });

    const start = (request.page - 1) * request.perPage;
    const pageIds = ranked.slice(start, start + request.perPage);
    if (pageIds.length === 0) {
      return buildPage<ProductListItem>([], ranked.length, request);
    }

    const products = await this.prisma.product.findMany({
      where: { id: { in: pageIds } },
      include: { variants: { orderBy: VARIANT_ORDER } },
    });
    const byId = new Map(products.map((product) => [product.id, product]));

    const items = pageIds
      .map((id) => byId.get(id))
      .filter((product): product is ProductWithVariants => product !== undefined)
      .map((product) => this.toListItem(product, store.lowStockThreshold));

    return buildPage(items, ranked.length, request);
  }

  private toListItem(
    product: ProductWithVariants,
    threshold: number,
  ): ProductListItem {
    const stats = summariseVariants(product.variants, threshold);

    return {
      id: product.id,
      externalId: product.externalId,
      name: product.name,
      status: product.status,
      imageUrl: product.imageUrl,
      brand: product.brand,
      categories: product.categories,
      sku: product.variants[0]?.sku ?? null,
      priceMin: stats.priceMin,
      priceMax: stats.priceMax,
      totalStock: stats.totalStock,
      variantCount: product.variants.length,
      lowestStockLevel: stats.lowestStockLevel,
      outOfStockVariants: stats.outOfStockVariants,
      lowStockVariants: stats.lowStockVariants,
      updatedAt: product.updatedAt.toISOString(),
    };
  }
}

// --- Pure helpers ----------------------------------------------------------

/**
 * A product's level is the worst level among its variants, and its price range
 * spans them. Everything here is derived at read time; there is deliberately no
 * denormalised price or stock column to drift out of sync.
 *
 * The per-level counts come from the same `resolveStockLevel` call that picks
 * the worst level, so a badge built on them can never disagree with the filter.
 */
function summariseVariants(
  variants: ProductVariant[],
  threshold: number,
): {
  priceMin: number;
  priceMax: number;
  totalStock: number | null;
  lowestStockLevel: StockLevel;
  outOfStockVariants: number;
  lowStockVariants: number;
} {
  let priceMin = 0;
  let priceMax = 0;
  let totalStock: number | null = null;
  let lowestStockLevel: StockLevel = 'UNTRACKED';
  let outOfStockVariants = 0;
  let lowStockVariants = 0;
  let first = true;

  for (const variant of variants) {
    const price = Number(variant.price);
    if (first) {
      priceMin = price;
      priceMax = price;
      first = false;
    } else {
      if (price < priceMin) priceMin = price;
      if (price > priceMax) priceMax = price;
    }

    const level = resolveStockLevel(
      variant.stock,
      variant.stockManaged,
      threshold,
    );
    if (LEVEL_SEVERITY[level] > LEVEL_SEVERITY[lowestStockLevel]) {
      lowestStockLevel = level;
    }
    if (level === 'OUT_OF_STOCK') outOfStockVariants += 1;
    if (level === 'LOW_STOCK') lowStockVariants += 1;

    if (variant.stockManaged && variant.stock !== null) {
      totalStock = (totalStock ?? 0) + variant.stock;
    }
  }

  return {
    priceMin,
    priceMax,
    totalStock,
    lowestStockLevel,
    outOfStockVariants,
    lowStockVariants,
  };
}

/**
 * Translates a product-level stock filter into variant predicates. "Lowest
 * level is LOW_STOCK" means no variant is out of stock AND at least one is low,
 * which is exactly what the worst-wins rule resolves to.
 */
function stockLevelFilter(
  level: StockLevel,
  threshold: number,
): Prisma.ProductWhereInput[] {
  const outOfStock: Prisma.ProductVariantWhereInput = {
    stockManaged: true,
    stock: { lte: 0 },
  };
  const lowStock: Prisma.ProductVariantWhereInput = {
    stockManaged: true,
    stock: { gt: 0, lte: threshold },
  };
  const inStock: Prisma.ProductVariantWhereInput = {
    stockManaged: true,
    stock: { gt: threshold },
  };

  switch (level) {
    case 'OUT_OF_STOCK':
      return [{ variants: { some: outOfStock } }];
    case 'LOW_STOCK':
      return [{ variants: { none: outOfStock } }, { variants: { some: lowStock } }];
    case 'IN_STOCK':
      return [
        { variants: { none: outOfStock } },
        { variants: { none: lowStock } },
        { variants: { some: inStock } },
      ];
    case 'UNTRACKED':
    default:
      // No variant tracks stock — which also covers a product with no variants.
      return [
        { variants: { none: { stockManaged: true, stock: { not: null } } } },
      ];
  }
}

function toVariantDto(
  variant: ProductVariant,
  threshold: number,
): ProductVariantDto {
  return {
    id: variant.id,
    externalId: variant.externalId,
    name: variant.name,
    sku: variant.sku,
    barcode: variant.barcode,
    price: Number(variant.price),
    compareAtPrice:
      variant.compareAtPrice === null ? null : Number(variant.compareAtPrice),
    costPrice: variant.costPrice === null ? null : Number(variant.costPrice),
    stock: variant.stock,
    stockManaged: variant.stockManaged,
    level: resolveStockLevel(variant.stock, variant.stockManaged, threshold),
    attributes: toAttributes(variant.attributes),
    position: variant.position,
  };
}

/** Variant attributes are stored as free-form JSON; the API only promises strings. */
function toAttributes(
  value: Prisma.JsonValue | null,
): Record<string, string> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const attributes: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (raw === null || raw === undefined) continue;
    attributes[key] = typeof raw === 'string' ? raw : String(raw);
  }
  return attributes;
}

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}
