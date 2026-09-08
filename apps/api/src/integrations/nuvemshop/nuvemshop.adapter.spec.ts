import { PlatformWriteUnverifiedError } from '../ecommerce/ecommerce-adapter.interface';
import { NuvemshopAdapter } from './nuvemshop.adapter';
import type { NuvemshopClient } from './nuvemshop.client';
import type {
  NuvemshopProduct,
  NuvemshopProductUpdateBody,
  NuvemshopVariantUpdateBody,
} from './nuvemshop.types';

/**
 * The write path, which had no test at all until this file existed.
 *
 * Every assertion here is about ONE thing: the exact body that leaves for the
 * platform. That is the only part of a write the store owner ever feels — a
 * field we send by accident changes their storefront, and a field we send with
 * a stale value silently overwrites what they just did in the platform's own
 * admin. So the fake client records bodies and the tests read them back.
 */

interface Recorded {
  products: Array<{ id: string; body: NuvemshopProductUpdateBody }>;
  variants: Array<{
    productId: string;
    variantId: string;
    body: NuvemshopVariantUpdateBody;
  }>;
}

function productFixture(): NuvemshopProduct {
  // mapProduct tolerates a sparse payload; this is the minimum it needs.
  return { id: 42, name: { pt: 'Camiseta Ogum' } } as unknown as NuvemshopProduct;
}

function fakeClient(overrides: Partial<NuvemshopClient> = {}): {
  client: NuvemshopClient;
  recorded: Recorded;
} {
  const recorded: Recorded = { products: [], variants: [] };

  const client = {
    async updateProduct(id: string, body: NuvemshopProductUpdateBody) {
      recorded.products.push({ id, body });
      return productFixture();
    },
    async updateVariant(
      productId: string,
      variantId: string,
      body: NuvemshopVariantUpdateBody,
    ) {
      recorded.variants.push({ productId, variantId, body });
      return {} as never;
    },
    async getProduct() {
      return productFixture();
    },
    ...overrides,
  } as unknown as NuvemshopClient;

  return { client, recorded };
}

describe('NuvemshopAdapter.updateProduct', () => {
  /**
   * The platform rejects a body carrying both fields with HTTP 422 ("Cannot
   * send both published and visibility. Use visibility only"), which made every
   * product save fail against a live store. `visibility` alone expresses all
   * three states, so `published` must never be in the body.
   */
  it.each([
    ['ACTIVE' as const, 'visible'],
    ['ARCHIVED' as const, 'hidden'],
    ['DRAFT' as const, 'unlisted'],
  ])('sends visibility=%s only, never published', async (status, visibility) => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateProduct('42', { status });

    expect(recorded.products[0].body.visibility).toBe(visibility);
    expect(recorded.products[0].body).not.toHaveProperty('published');
  });

  it('leaves visibility out entirely when the status was not edited', async () => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateProduct('42', { name: 'Nome novo' });

    expect(recorded.products[0].body).not.toHaveProperty('visibility');
    expect(recorded.products[0].body).not.toHaveProperty('published');
  });
});

describe('NuvemshopAdapter.updateVariant', () => {
  it('touches neither price nor promotional_price when only stock was edited', async () => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateVariant('42', '7', { stock: 3 });

    expect(recorded.variants[0].body).toEqual({ stock: 3 });
  });

  /**
   * Canonical `price` is what the customer pays and `compareAtPrice` the
   * crossed-out original — the inverse of how the platform stores a promotion.
   */
  it('maps a promotion to price=original and promotional_price=effective', async () => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateVariant('42', '7', {
      price: 89.9,
      compareAtPrice: 129.9,
    });

    expect(recorded.variants[0].body.price).toBe('129.90');
    expect(recorded.variants[0].body.promotional_price).toBe('89.90');
  });

  /**
   * Clearing the promotion is a real intent and must keep working — but only
   * when the operator actually asked for it by sending compareAtPrice: null.
   * The dialog used to send that on every save, which wiped live promotions.
   */
  it('clears the promotion when compareAtPrice is explicitly null', async () => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateVariant('42', '7', {
      price: 129.9,
      compareAtPrice: null,
    });

    expect(recorded.variants[0].body.promotional_price).toBeNull();
  });

  /**
   * A promotion is TWO numbers, and a patch carrying only the crossed-out one
   * cannot express it: the platform needs both to know what the customer pays.
   * The dangerous reading is to treat the missing half as "no promotion" and
   * send promotional_price: null — that silently ENDS a live promotion when the
   * operator was trying to start one.
   */
  it('ignores a comparative that arrives without a price, instead of clearing the promotion', async () => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateVariant('42', '7', {
      compareAtPrice: 129.9,
    });

    expect(recorded.variants[0].body).not.toHaveProperty('promotional_price');
    expect(recorded.variants[0].body).not.toHaveProperty('price');
  });

  it('leaves the promotion alone when only the price was edited', async () => {
    const { client, recorded } = fakeClient();

    await new NuvemshopAdapter(client).updateVariant('42', '7', { price: 129.9 });

    expect(recorded.variants[0].body).not.toHaveProperty('promotional_price');
  });

  /**
   * The write is a PUT followed by a second request that re-reads the product
   * aggregate. When only the re-read fails, the store HAS already changed —
   * reporting that as "nothing was saved" is the one lie the operator cannot
   * recover from, because they retry and change the store twice.
   */
  it('reports an unverified write, not a failure, when only the re-read fails', async () => {
    const { client } = fakeClient({
      async getProduct() {
        throw new Error('502 Bad Gateway');
      },
    });

    await expect(
      new NuvemshopAdapter(client).updateVariant('42', '7', { stock: 3 }),
    ).rejects.toBeInstanceOf(PlatformWriteUnverifiedError);
  });

  it('still fails outright when the write itself is rejected', async () => {
    const { client } = fakeClient({
      async updateVariant() {
        throw new Error('422 Unprocessable Entity');
      },
    });

    const promise = new NuvemshopAdapter(client).updateVariant('42', '7', {
      stock: 3,
    });

    await expect(promise).rejects.toThrow('422 Unprocessable Entity');
    await expect(promise).rejects.not.toBeInstanceOf(PlatformWriteUnverifiedError);
  });
});
