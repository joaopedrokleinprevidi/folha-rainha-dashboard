import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ConnectionStatus, Platform } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from './store-scope.service';

/**
 * Mirrors `StoreSummary` in apps/web/types/api.ts. The credentials live in
 * StoreConnection and only its `status` ever leaves this service — the
 * ciphered token is never part of a select.
 */
export interface StoreSummary {
  id: string;
  name: string;
  platform: Platform;
  domain: string | null;
  /** What the owner pays themselves. Exists only in the month's result. */
  ownerMonthlySalary: number | null;
  currency: string;
  lowStockThreshold: number;
  monthlyRevenueGoal: number | null;
  shippingIsPassThrough: boolean;
  deadStockDays: number;
  isDemo: boolean;
  lastSyncedAt: string | null;
  connectionStatus: ConnectionStatus | null;
  counts: {
    products: number;
    orders: number;
    customers: number;
  };
}

export interface UpdateStoreInput {
  lowStockThreshold?: number;
  monthlyRevenueGoal?: number | null;
  /** Null clears it; the month's result then warns it prices the work at zero. */
  ownerMonthlySalary?: number | null;
  shippingIsPassThrough?: boolean;
  deadStockDays?: number;
}

const STORE_SUMMARY_SELECT = {
  id: true,
  name: true,
  platform: true,
  domain: true,
  currency: true,
  lowStockThreshold: true,
  monthlyRevenueGoal: true,
  ownerMonthlySalary: true,
  shippingIsPassThrough: true,
  deadStockDays: true,
  isDemo: true,
  lastSyncedAt: true,
  connection: { select: { status: true } },
  _count: { select: { products: true, orders: true, customers: true } },
} satisfies Prisma.StoreSelect;

type StoreSummaryRow = Prisma.StoreGetPayload<{ select: typeof STORE_SUMMARY_SELECT }>;

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(): Promise<StoreSummary[]> {
    const stores = await this.prisma.store.findMany({
      select: STORE_SUMMARY_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    return stores.map(toStoreSummary);
  }

  async current(storeId?: string | null): Promise<StoreSummary> {
    const store = await this.storeScope.resolve(storeId);
    return this.findSummary(store.id);
  }

  async update(storeId: string, input: UpdateStoreInput): Promise<StoreSummary> {
    // Never trust the id off the wire: resolve() validates it exists first.
    const id = await this.storeScope.requireId(storeId);

    // Only the keys actually sent are written, so a form that edits one
    // setting cannot blank the others.
    const data: Prisma.StoreUpdateInput = {};
    if (input.lowStockThreshold !== undefined) data.lowStockThreshold = input.lowStockThreshold;
    if (input.monthlyRevenueGoal !== undefined) data.monthlyRevenueGoal = input.monthlyRevenueGoal;
    if (input.ownerMonthlySalary !== undefined) data.ownerMonthlySalary = input.ownerMonthlySalary;
    if (input.shippingIsPassThrough !== undefined) {
      data.shippingIsPassThrough = input.shippingIsPassThrough;
    }
    if (input.deadStockDays !== undefined) data.deadStockDays = input.deadStockDays;

    if (Object.keys(data).length > 0) {
      await this.prisma.store.update({ where: { id }, data });
    }

    return this.findSummary(id);
  }

  private async findSummary(id: string): Promise<StoreSummary> {
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id },
      select: STORE_SUMMARY_SELECT,
    });
    return toStoreSummary(store);
  }
}

function toStoreSummary(row: StoreSummaryRow): StoreSummary {
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    domain: row.domain,
    currency: row.currency,
    lowStockThreshold: row.lowStockThreshold,
    monthlyRevenueGoal:
      row.monthlyRevenueGoal === null ? null : Number(row.monthlyRevenueGoal),
    ownerMonthlySalary:
      row.ownerMonthlySalary === null ? null : Number(row.ownerMonthlySalary),
    shippingIsPassThrough: row.shippingIsPassThrough,
    deadStockDays: row.deadStockDays,
    isDemo: row.isDemo,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    connectionStatus: row.connection?.status ?? null,
    counts: {
      products: row._count.products,
      orders: row._count.orders,
      customers: row._count.customers,
    },
  };
}
