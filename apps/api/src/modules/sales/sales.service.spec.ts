import { Logger, UnprocessableEntityException } from '@nestjs/common';
import { createManualSaleBody, type CreateManualSaleBody } from './sales.schemas';
import { SalesService } from './sales.service';

// The order detail is not what this file is about: the identity stub keeps the
// success path from needing a full Prisma row just to reach the assertion.
jest.mock('../orders/orders.service', () => ({
  orderDetailSelect: {},
  toOrderDetail: (order: unknown) => order,
}));

/**
 * The stock rule.
 *
 * `product_variants.stock >= 0` is a database CHECK constraint, which means a
 * sale that oversells does not return a bad number — it throws a Postgres
 * error at the operator. So the rule is enforced twice on the way in: once as
 * a pre-check that can say WHICH variant is short and by how much, and once
 * inside the UPDATE itself, where the guard cannot be raced.
 *
 * Everything below drives SalesService against a stubbed Prisma and asserts on
 * the statements it issues, because the statements are the guarantee.
 */

// --- Harness ---------------------------------------------------------------

interface VariantSeed {
  id: string;
  productName?: string;
  name?: string | null;
  sku?: string | null;
  price?: number;
  stock?: number | null;
  stockManaged?: boolean;
}

function variantRow(seed: VariantSeed) {
  return {
    id: seed.id,
    externalId: `ext-${seed.id}`,
    name: seed.name ?? null,
    sku: seed.sku ?? null,
    price: seed.price ?? 100,
    stock: seed.stock === undefined ? 10 : seed.stock,
    stockManaged: seed.stockManaged ?? true,
    product: {
      id: `product-${seed.id}`,
      externalId: `ext-product-${seed.id}`,
      name: seed.productName ?? 'Camiseta Iemanjá',
      imageUrl: null,
    },
  };
}

function harness(seeds: VariantSeed[]) {
  const productVariant = {
    findMany: jest.fn().mockResolvedValue(seeds.map(variantRow)),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  };

  const order = {
    aggregate: jest.fn().mockResolvedValue({ _max: { number: 41 } }),
    create: jest.fn().mockResolvedValue({ id: 'order-1' }),
    update: jest.fn().mockResolvedValue({}),
    findFirst: jest.fn().mockResolvedValue({ id: 'order-1' }),
    delete: jest.fn().mockResolvedValue({}),
  };

  const client = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    productVariant,
    order,
    orderItem: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    orderCoupon: { create: jest.fn().mockResolvedValue({}) },
    customer: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'customer-1' }),
      update: jest.fn().mockResolvedValue({}),
    },
  };

  const prisma = {
    ...client,
    coupon: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn((run: (tx: typeof client) => unknown) => run(client)),
  };

  const storeScope = {
    resolve: jest.fn().mockResolvedValue({ id: 'store-1', currency: 'BRL' }),
    requireId: jest.fn().mockResolvedValue('store-1'),
  };

  const commissionEngine = {
    recalculateForOrder: jest.fn().mockResolvedValue(undefined),
    recalculateForCoupon: jest.fn().mockResolvedValue(undefined),
  };

  const platform = {
    pushVariant: jest.fn().mockResolvedValue({ verified: true }),
  };

  const service = new SalesService(
    prisma as never,
    storeScope as never,
    commissionEngine as never,
    platform as never,
  );

  return { service, prisma, productVariant, order, platform };
}

beforeAll(() => {
  // The service logs every registered sale; the assertions are the output here.
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});

afterAll(() => {
  jest.restoreAllMocks();
});

function saleBody(overrides: Record<string, unknown> = {}): CreateManualSaleBody {
  return createManualSaleBody.parse({
    channel: 'INSTAGRAM',
    paymentMethodKind: 'PIX',
    items: [{ variantId: 'v1', quantity: 1 }],
    ...overrides,
  });
}

// --- Telling the storefront the shelf moved --------------------------------

/**
 * A counter sale that only lowers stock HERE is a lie with a delay on it: the
 * storefront keeps offering pieces that are already in someone's bag, and the
 * next sync overwrites our number with the platform's, so the decrement quietly
 * disappears. The push is what makes a manual sale mean anything.
 */
describe('SalesService.create — pushing the decrement to the platform', () => {
  it('sends the post-sale number, not the amount sold', async () => {
    const { service, productVariant, platform } = harness([{ id: 'v1', stock: 10 }]);
    // The second findMany is the read-back inside the transaction: the shelf
    // after the decrement, straight from the row the UPDATE just touched.
    productVariant.findMany
      .mockResolvedValueOnce([variantRow({ id: 'v1', stock: 10 })])
      .mockResolvedValueOnce([variantRow({ id: 'v1', stock: 7 })]);

    await service.create(saleBody({ items: [{ variantId: 'v1', quantity: 3 }] }));

    expect(platform.pushVariant).toHaveBeenCalledTimes(1);
    expect(platform.pushVariant).toHaveBeenCalledWith(
      'store-1',
      'ext-product-v1',
      'ext-v1',
      { stock: 7 },
      expect.anything(),
    );
  });

  it('sends nothing for an on-demand sale, which never touched the shelf', async () => {
    const { service, platform } = harness([{ id: 'v1', stock: 10 }]);

    await service.create(
      saleBody({ isOnDemand: true, items: [{ variantId: 'v1', quantity: 3 }] }),
    );

    expect(platform.pushVariant).not.toHaveBeenCalled();
  });

  /**
   * The sale happened at the counter. Undoing it because the platform was
   * unreachable would lose money that was really taken — so the sale stands and
   * the screen says which pieces did not make it to the store.
   */
  it('keeps the sale and names the piece when the platform refuses', async () => {
    const { service, productVariant, platform } = harness([{ id: 'v1', stock: 10 }]);
    productVariant.findMany
      .mockResolvedValueOnce([variantRow({ id: 'v1', stock: 10 })])
      .mockResolvedValueOnce([variantRow({ id: 'v1', stock: 7 })]);
    platform.pushVariant.mockRejectedValue(new Error('502 Bad Gateway'));

    const detail = await service.create(
      saleBody({ items: [{ variantId: 'v1', quantity: 3 }] }),
    );

    expect(detail).toMatchObject({ id: 'order-1' });
    expect((detail as { warning?: string }).warning).toMatch(/Camiseta Iemanjá/);
  });
});

// --- Taking stock off the shelf --------------------------------------------

describe('SalesService.create — stock', () => {
  it('decrements exactly what was sold, with the guard in the WHERE clause', async () => {
    const { service, productVariant } = harness([{ id: 'v1', stock: 10 }]);

    await service.create(saleBody({ items: [{ variantId: 'v1', quantity: 3 }] }));

    expect(productVariant.updateMany).toHaveBeenCalledTimes(1);
    expect(productVariant.updateMany).toHaveBeenCalledWith({
      // Read and write in one statement: a sync that lowers the stock between
      // the pre-check and this update cannot slip through. `product.storeId` is
      // there so this write is scoped exactly like `restoreStock` — the two used
      // to disagree, which is a trap for whoever reorders the calls above.
      where: {
        id: 'v1',
        product: { storeId: 'store-1' },
        stockManaged: true,
        stock: { gte: 3 },
      },
      data: { stock: { decrement: 3 } },
    });
  });

  it('aggregates per variant, not per line', async () => {
    const { service, productVariant } = harness([{ id: 'v1', stock: 10 }]);

    await service.create(
      saleBody({
        items: [
          { variantId: 'v1', quantity: 2 },
          { variantId: 'v1', quantity: 3 },
        ],
      }),
    );

    expect(productVariant.updateMany).toHaveBeenCalledTimes(1);
    expect(productVariant.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'v1',
        product: { storeId: 'store-1' },
        stockManaged: true,
        stock: { gte: 5 },
      },
      data: { stock: { decrement: 5 } },
    });
  });

  it('refuses a second line that spends what the first line already took', async () => {
    // Three on the shelf, two lines of two: checking each line on its own would
    // let both pass and oversell by one.
    const { service, prisma } = harness([{ id: 'v1', stock: 3 }]);

    await expect(
      service.create(
        saleBody({
          items: [
            { variantId: 'v1', quantity: 2 },
            { variantId: 'v1', quantity: 2 },
          ],
        }),
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects the whole sale, not only the short line', async () => {
    const { service, prisma } = harness([
      { id: 'v1', stock: 10 },
      { id: 'v2', stock: 0 },
    ]);

    await expect(
      service.create(
        saleBody({
          items: [
            { variantId: 'v1', quantity: 1 },
            { variantId: 'v2', quantity: 1 },
          ],
        }),
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    // Nothing was written at all — no order, no items, no stock movement.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  describe('the message the operator reads', () => {
    it('names the variant, what is there and what was asked for', async () => {
      const { service } = harness([
        {
          id: 'v1',
          productName: 'Camiseta Iemanjá',
          name: 'M / Azul',
          sku: 'CAM-IEM-M',
          stock: 3,
        },
      ]);

      await expect(
        service.create(saleBody({ items: [{ variantId: 'v1', quantity: 5 }] })),
      ).rejects.toThrow(
        'Estoque insuficiente — Camiseta Iemanjá — M / Azul (SKU CAM-IEM-M): 3 disponível(is), 5 solicitada(s).',
      );
    });

    it('lists every short variant in one answer, not just the first', async () => {
      const { service } = harness([
        { id: 'v1', productName: 'Camiseta', sku: 'CAM', stock: 1 },
        { id: 'v2', productName: 'Caneca', sku: 'CAN', stock: 0 },
      ]);

      const message = await service
        .create(
          saleBody({
            items: [
              { variantId: 'v1', quantity: 2 },
              { variantId: 'v2', quantity: 4 },
            ],
          }),
        )
        .then(
          () => 'a venda passou',
          (error: Error) => error.message,
        );

      expect(message).toContain('Camiseta (SKU CAM): 1 disponível(is), 2 solicitada(s)');
      expect(message).toContain('Caneca (SKU CAN): 0 disponível(is), 4 solicitada(s)');
    });
  });

  describe('variants that have no stock to move', () => {
    it('leaves an untracked variant alone', async () => {
      const { service, productVariant } = harness([
        { id: 'v1', stockManaged: false, stock: 0 },
      ]);

      await service.create(saleBody({ items: [{ variantId: 'v1', quantity: 5 }] }));

      expect(productVariant.updateMany).not.toHaveBeenCalled();
    });

    it('leaves a variant whose stock was never counted alone', async () => {
      // Moving a null would invent a number the store never had.
      const { service, productVariant } = harness([{ id: 'v1', stock: null }]);

      await service.create(saleBody({ items: [{ variantId: 'v1', quantity: 5 }] }));

      expect(productVariant.updateMany).not.toHaveBeenCalled();
    });

    it('still moves the tracked variants of a mixed sale', async () => {
      const { service, productVariant } = harness([
        { id: 'v1', stock: 10 },
        { id: 'v2', stockManaged: false, stock: null },
      ]);

      await service.create(
        saleBody({
          items: [
            { variantId: 'v1', quantity: 2 },
            { variantId: 'v2', quantity: 9 },
          ],
        }),
      );

      expect(productVariant.updateMany).toHaveBeenCalledTimes(1);
      expect(productVariant.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ id: 'v1' }) }),
      );
    });
  });

  it('never touches the shelf for an on-demand sale', async () => {
    // Produced for this order: there was nothing on a shelf to take.
    const { service, productVariant } = harness([{ id: 'v1', stock: 0 }]);

    await service.create(
      saleBody({ isOnDemand: true, items: [{ variantId: 'v1', quantity: 5 }] }),
    );

    expect(productVariant.updateMany).not.toHaveBeenCalled();
  });

  it('turns a lost race into a 422 instead of a constraint violation', async () => {
    // The pre-check saw 10; the sync lowered it before the UPDATE ran, so the
    // conditional update matches no row and the sale is refused cleanly.
    const { service, productVariant } = harness([{ id: 'v1', stock: 10 }]);
    productVariant.updateMany.mockResolvedValue({ count: 0 });

    const error = await service
      .create(saleBody({ items: [{ variantId: 'v1', quantity: 3 }] }))
      .then(
        () => null,
        (thrown: Error) => thrown,
      );

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(error?.message).toContain('3 unidade(s) não estão mais disponíveis');
  });
});

// --- Putting it back -------------------------------------------------------

describe('SalesService.remove — stock', () => {
  function manualOrder(overrides: Record<string, unknown> = {}) {
    return {
      id: 'order-1',
      number: 42,
      source: 'MANUAL',
      isOnDemand: false,
      subtotal: 100,
      discount: 0,
      shipping: 0,
      placedAt: new Date('2026-08-20T14:05:00Z'),
      paidAt: new Date('2026-08-20T14:05:00Z'),
      paymentStatus: 'PAID',
      coupons: [],
      items: [{ variantId: 'v1', quantity: 2 }],
      ...overrides,
    };
  }

  it('puts back exactly what the sale took, aggregated per variant', async () => {
    const { service, order, productVariant } = harness([]);
    order.findFirst.mockResolvedValue(
      manualOrder({
        items: [
          { variantId: 'v1', quantity: 2 },
          { variantId: 'v1', quantity: 3 },
        ],
      }),
    );

    await service.remove('order-1');

    expect(productVariant.updateMany).toHaveBeenCalledTimes(1);
    expect(productVariant.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'v1',
        product: { storeId: 'store-1' },
        stockManaged: true,
        stock: { not: null },
      },
      data: { stock: { increment: 5 } },
    });
  });

  it('gives nothing back for an on-demand sale, which took nothing', async () => {
    const { service, order, productVariant } = harness([]);
    order.findFirst.mockResolvedValue(manualOrder({ isOnDemand: true }));

    await service.remove('order-1');

    expect(productVariant.updateMany).not.toHaveBeenCalled();
    expect(order.delete).toHaveBeenCalledWith({ where: { id: 'order-1' } });
  });

  it('skips an item whose variant is no longer linked', async () => {
    const { service, order, productVariant } = harness([]);
    order.findFirst.mockResolvedValue(
      manualOrder({
        items: [
          { variantId: null, quantity: 4 },
          { variantId: 'v1', quantity: 1 },
        ],
      }),
    );

    await service.remove('order-1');

    expect(productVariant.updateMany).toHaveBeenCalledTimes(1);
    expect(productVariant.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { stock: { increment: 1 } } }),
    );
  });

  it('restores and deletes inside the same transaction', async () => {
    const { service, order, prisma } = harness([]);
    order.findFirst.mockResolvedValue(manualOrder());

    await service.remove('order-1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(order.delete).toHaveBeenCalledWith({ where: { id: 'order-1' } });
  });
});
