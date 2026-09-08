import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isRevenueOrder } from '../../domain/ecommerce/metrics';
import {
  buildPage,
  normalizePageRequest,
  type Page,
} from '../../domain/ecommerce/types/pagination';
import { netAdjustments } from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  ADJUSTMENT_ORDER_BY,
  orderAdjustmentSelect,
  toOrderAdjustmentDto,
} from '../sales/sales.schemas';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  ListOrdersQuery,
  OrderDetail,
  OrderItemDto,
  OrderListItem,
  OrderSort,
} from './orders.schemas';

/**
 * Everything a list row needs, in one shape. `items` is pulled only for its
 * quantities: `itemCount` is the number of units sold, not the number of rows.
 */
export const orderListSelect = {
  id: true,
  number: true,
  customerId: true,
  contactName: true,
  contactEmail: true,
  status: true,
  paymentStatus: true,
  fulfillmentStatus: true,
  total: true,
  currency: true,
  placedAt: true,
  source: true,
  channel: true,
  customer: { select: { name: true } },
  items: { select: { quantity: true } },
} satisfies Prisma.OrderSelect;

export type OrderListRow = Prisma.OrderGetPayload<{
  select: typeof orderListSelect;
}>;

/**
 * Exported because a manual sale is answered with the very same shape: the
 * whole point of typing one in is that from here on it is indistinguishable
 * from a synced order, so it must never be described by a second DTO.
 */
export const orderDetailSelect = {
  ...orderListSelect,
  contactPhone: true,
  subtotal: true,
  discount: true,
  shipping: true,
  tax: true,
  gateway: true,
  paymentMethod: true,
  paymentMethodKind: true,
  cardBrand: true,
  installments: true,
  feeOverride: true,
  isOnDemand: true,
  notes: true,
  shippingMethod: true,
  shippingCity: true,
  shippingState: true,
  shippingZip: true,
  trackingNumber: true,
  paidAt: true,
  cancelledAt: true,
  items: {
    select: {
      id: true,
      productId: true,
      name: true,
      variantName: true,
      sku: true,
      imageUrl: true,
      unitPrice: true,
      quantity: true,
      total: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  adjustments: {
    select: orderAdjustmentSelect,
    orderBy: ADJUSTMENT_ORDER_BY,
  },
} satisfies Prisma.OrderSelect;

export type OrderDetailRow = Prisma.OrderGetPayload<{
  select: typeof orderDetailSelect;
}>;

const ORDER_SORT_CLAUSES: Record<
  OrderSort,
  Prisma.OrderOrderByWithRelationInput[]
> = {
  placed_desc: [{ placedAt: 'desc' }, { number: 'desc' }],
  placed_asc: [{ placedAt: 'asc' }, { number: 'asc' }],
  total_desc: [{ total: 'desc' }, { placedAt: 'desc' }],
  total_asc: [{ total: 'asc' }, { placedAt: 'desc' }],
};

/** Orders.number is a 32-bit int, so only a term that fits one can be one. */
const ORDER_NUMBER_TERM = /^\d{1,9}$/;

/**
 * Shared with the customers module, which embeds a customer's orders using the
 * very same row shape. Exported as a plain function so neither module has to
 * depend on the other's provider.
 */
export function toOrderListItem(order: OrderListRow): OrderListItem {
  return {
    id: order.id,
    number: order.number,
    customerName: order.customer?.name ?? order.contactName ?? null,
    customerId: order.customerId,
    contactEmail: order.contactEmail,
    status: order.status,
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    total: Number(order.total),
    currency: order.currency,
    itemCount: order.items.reduce((units, item) => units + item.quantity, 0),
    placedAt: order.placedAt.toISOString(),
    source: order.source,
    channel: order.channel,
  };
}

/**
 * The detail shape, as a plain function for the same reason as the list one:
 * the sales module answers with it after creating or editing a manual sale,
 * and neither module should have to inject the other's provider to do so.
 */
export function toOrderDetail(order: OrderDetailRow): OrderDetail {
  const adjustments = order.adjustments.map(toOrderAdjustmentDto);

  return {
    ...toOrderListItem(order),
    contactName: order.contactName,
    contactPhone: order.contactPhone,
    subtotal: Number(order.subtotal),
    discount: Number(order.discount),
    shipping: Number(order.shipping),
    tax: Number(order.tax),
    gateway: order.gateway,
    paymentMethod: order.paymentMethod,
    paymentMethodKind: order.paymentMethodKind,
    cardBrand: order.cardBrand,
    installments: order.installments,
    feeOverride: order.feeOverride === null ? null : Number(order.feeOverride),
    isOnDemand: order.isOnDemand,
    notes: order.notes,
    shippingMethod: order.shippingMethod,
    shippingCity: order.shippingCity,
    shippingState: order.shippingState,
    shippingZip: order.shippingZip,
    trackingNumber: order.trackingNumber,
    paidAt: order.paidAt?.toISOString() ?? null,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    items: order.items.map(
      (item): OrderItemDto => ({
        id: item.id,
        productId: item.productId,
        name: item.name,
        variantName: item.variantName,
        sku: item.sku,
        imageUrl: item.imageUrl,
        unitPrice: Number(item.unitPrice),
        quantity: item.quantity,
        total: Number(item.total),
      }),
    ),
    countsAsRevenue: isRevenueOrder({
      status: order.status,
      paymentStatus: order.paymentStatus,
    }),
    adjustments,
    // The sign convention lives in the profit engine and nowhere else.
    adjustmentsTotal: netAdjustments(adjustments),
  };
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: ListOrdersQuery): Promise<Page<OrderListItem>> {
    const storeId = await this.storeScope.requireId(query.storeId);
    const pageRequest = normalizePageRequest({
      page: query.page,
      perPage: query.perPage,
    });
    const where = this.buildWhere(storeId, query);

    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        select: orderListSelect,
        orderBy: ORDER_SORT_CLAUSES[query.sort],
        skip: (pageRequest.page - 1) * pageRequest.perPage,
        take: pageRequest.perPage,
      }),
      this.prisma.order.count({ where }),
    ]);

    return buildPage(rows.map(toOrderListItem), total, pageRequest);
  }

  async findOne(id: string, storeId?: string): Promise<OrderDetail> {
    const scopedStoreId = await this.storeScope.requireId(storeId);

    // findFirst rather than findUnique: the store scope is part of the lookup,
    // so an id belonging to another store is a 404 and not a leak.
    const order = await this.prisma.order.findFirst({
      where: { id, storeId: scopedStoreId },
      select: orderDetailSelect,
    });
    if (!order) throw new NotFoundException('Pedido não encontrado.');

    return toOrderDetail(order);
  }

  private buildWhere(
    storeId: string,
    query: ListOrdersQuery,
  ): Prisma.OrderWhereInput {
    const where: Prisma.OrderWhereInput = { storeId };

    if (query.status) where.status = query.status;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.fulfillmentStatus) where.fulfillmentStatus = query.fulfillmentStatus;

    if (query.from || query.to) {
      where.placedAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }

    const search = query.search;
    if (search) {
      const or: Prisma.OrderWhereInput[] = [
        { contactName: { contains: search, mode: 'insensitive' } },
        { contactEmail: { contains: search, mode: 'insensitive' } },
      ];
      if (ORDER_NUMBER_TERM.test(search)) {
        or.unshift({ number: Number(search) });
      }
      where.OR = or;
    }

    return where;
  }
}
