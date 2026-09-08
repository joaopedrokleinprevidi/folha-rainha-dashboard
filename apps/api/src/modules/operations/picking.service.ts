import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { rangeLengthInDays, resolveDateRange } from '../analytics/date-range';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  MAX_WINDOW_DAYS,
  UNSHIPPED_FULFILLMENT_STATUSES,
  revenueOrderFilter,
  serializeRange,
  todayInTimezone,
  type PickingListLine,
  type PickingListQuery,
  type PickingListResponse,
} from './operations.schemas';

/**
 * The list you carry to the shelf.
 *
 * Two views of one batch. `orders` is what has to go out — one line per parcel,
 * with where it is going. `lines` is the same merchandise regrouped by variant,
 * so a SKU that four different orders need is walked to once, picked four
 * times, and then split at the packing table. Each line carries the order
 * numbers that want it, which is what makes that split possible.
 *
 * The default batch is "paid but not yet out the door": an unpaid order is not
 * picked, and an order already shipped is not picked again. Passing an explicit
 * fulfillment status narrows the batch without ever relaxing the payment rule.
 */

/** A paper picking list past this is not a list, it is a warehouse day. */
const MAX_PICKING_ORDERS = 1000;

const ORDER_SELECT = {
  id: true,
  number: true,
  contactName: true,
  shippingMethod: true,
  shippingCity: true,
  shippingState: true,
  customer: { select: { name: true } },
  items: {
    select: {
      productId: true,
      variantId: true,
      name: true,
      variantName: true,
      sku: true,
      imageUrl: true,
      quantity: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.OrderSelect;

type PickingOrder = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;
type PickingItem = PickingOrder['items'][number];

/** A line under construction: the response shape plus the de-duplicated set. */
interface LineDraft extends Omit<PickingListLine, 'orderNumbers'> {
  orderNumbers: Set<number>;
}

@Injectable()
export class PickingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: PickingListQuery): Promise<PickingListResponse> {
    const store = await this.storeScope.resolve(query.storeId);

    // Today, in the store's timezone, is the batch you are packing right now.
    // A lone `to` reads as "that day"; a lone `from` as "since then".
    const today = todayInTimezone(store.timezone);
    const to = query.to ?? today;
    const from = query.from ?? to;
    const range = resolveDateRange(
      { range: 'custom', from, to },
      store.timezone,
    );

    if (rangeLengthInDays(range) > MAX_WINDOW_DAYS) {
      throw new BadRequestException(
        `A lista de separação cobre no máximo ${MAX_WINDOW_DAYS} dias. Escolha um período menor.`,
      );
    }

    const orders = await this.prisma.order.findMany({
      where: {
        storeId: store.id,
        ...revenueOrderFilter,
        fulfillmentStatus: query.status
          ? { equals: query.status }
          : { in: UNSHIPPED_FULFILLMENT_STATUSES },
        placedAt: { gte: range.start, lt: range.end },
      },
      select: ORDER_SELECT,
      orderBy: [{ number: 'asc' }],
      // One over the cap, so a batch too large to be useful is refused rather
      // than silently truncated into a list that would ship the wrong boxes.
      take: MAX_PICKING_ORDERS + 1,
    });

    if (orders.length > MAX_PICKING_ORDERS) {
      throw new BadRequestException(
        `O período tem mais de ${MAX_PICKING_ORDERS} pedidos para separar. Escolha um período menor.`,
      );
    }

    const lines = buildLines(orders);

    return {
      range: serializeRange(range),
      orders: orders.map((order) => ({
        id: order.id,
        number: order.number,
        customerName: order.customer?.name ?? order.contactName ?? null,
        itemCount: countUnits(order.items),
        shippingMethod: order.shippingMethod,
        shippingCity: order.shippingCity,
        shippingState: order.shippingState,
      })),
      lines,
      totalUnits: lines.reduce((units, line) => units + line.quantity, 0),
    };
  }
}

// --- Pure helpers ----------------------------------------------------------

function countUnits(items: readonly PickingItem[]): number {
  return items.reduce((units, item) => units + item.quantity, 0);
}

/**
 * One line per distinct piece of merchandise across the whole batch.
 *
 * Grouping prefers the variant id, because that is the one identifier that is
 * unambiguous. Order items keep soft links, though — the catalog row may have
 * been deleted upstream while the sale remains — so a SKU is the next best key,
 * and a name is the last resort. Two items only merge when they name the same
 * thing by the same means.
 */
function buildLines(orders: readonly PickingOrder[]): PickingListLine[] {
  const drafts = new Map<string, LineDraft>();

  for (const order of orders) {
    for (const item of order.items) {
      const key = lineKey(item);
      const draft = drafts.get(key);

      if (!draft) {
        drafts.set(key, {
          productId: item.productId,
          variantId: item.variantId,
          name: item.name,
          variantName: item.variantName,
          sku: item.sku,
          imageUrl: item.imageUrl,
          quantity: item.quantity,
          orderNumbers: new Set([order.number]),
        });
        continue;
      }

      draft.quantity += item.quantity;
      draft.orderNumbers.add(order.number);
      // A later sale may carry a detail the first one lost (an image, a SKU
      // recorded after the fact). Filling the gap never overwrites what is set.
      draft.productId ??= item.productId;
      draft.variantId ??= item.variantId;
      draft.variantName ??= item.variantName;
      draft.sku ??= item.sku;
      draft.imageUrl ??= item.imageUrl;
    }
  }

  return [...drafts.values()]
    .map((draft) => ({
      ...draft,
      orderNumbers: [...draft.orderNumbers].sort((a, b) => a - b),
    }))
    .sort(byShelfOrder);
}

function lineKey(item: PickingItem): string {
  if (item.variantId) return `v:${item.variantId}`;
  if (item.sku) return `s:${item.sku.trim().toLowerCase()}`;
  return `n:${item.name}\u0000${item.variantName ?? ''}`;
}

/** Alphabetical by product, then by variation: the order a shelf is walked. */
function byShelfOrder(a: PickingListLine, b: PickingListLine): number {
  const byName = a.name.localeCompare(b.name, 'pt-BR');
  if (byName !== 0) return byName;
  return (a.variantName ?? '').localeCompare(b.variantName ?? '', 'pt-BR');
}
