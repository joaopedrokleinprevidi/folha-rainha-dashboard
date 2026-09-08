import {
  mapCoupon,
  mapCouponType,
  mapCustomer,
  mapFulfillmentStatus,
  mapOrder,
  mapOrderCoupons,
  mapOrderItem,
  mapOrderStatus,
  mapPaymentMethodKind,
  mapPaymentStatus,
  mapProduct,
  mapProductStatus,
  mapStore,
  mapVariant,
  parseDate,
  parseMoney,
  parseMoneyOrNull,
  pickI18n,
  roundMoney,
  toNuvemshopMoney,
} from './nuvemshop.mapper';
import type {
  NuvemshopCoupon,
  NuvemshopCustomer,
  NuvemshopI18nField,
  NuvemshopOrder,
  NuvemshopProduct,
  NuvemshopStore,
  NuvemshopVariant,
} from './nuvemshop.types';

/**
 * The seam between a foreign platform and the domain.
 *
 * Everything here is a pure function, and everything downstream — the whole
 * dashboard — trusts that these shapes came out normalised. The fixtures below
 * are shaped like real Nuvemshop responses: translatable objects, money as
 * decimal strings, ids as numbers, stock as an empty string for "unlimited",
 * and a long tail of keys that simply are not there on older stores.
 */

// --- Primitives ------------------------------------------------------------

describe('pickI18n', () => {
  it('prefers Portuguese', () => {
    expect(pickI18n({ pt: 'Camiseta', es: 'Remera', en: 'T-shirt' })).toBe('Camiseta');
  });

  it('falls back to Spanish when Portuguese is missing', () => {
    expect(pickI18n({ es: 'Remera', en: 'T-shirt' })).toBe('Remera');
  });

  it('falls back to English when neither pt nor es exists', () => {
    expect(pickI18n({ en: 'T-shirt' })).toBe('T-shirt');
  });

  it('treats a blank translation as missing and keeps walking the chain', () => {
    expect(pickI18n({ pt: '', es: '   ', en: 'T-shirt' })).toBe('T-shirt');
    expect(pickI18n({ pt: null, es: 'Remera', en: 'T-shirt' })).toBe('Remera');
  });

  it('falls back to the first non-empty value for a language we do not rank', () => {
    expect(pickI18n({ fr: 'Chemise' })).toBe('Chemise');
    expect(pickI18n({ pt: '', de: 'Hemd' })).toBe('Hemd');
  });

  it('accepts the plain-string form and trims it', () => {
    expect(pickI18n('  Caneca Ogum  ')).toBe('Caneca Ogum');
  });

  it('honours an explicit preferred language ahead of the default order', () => {
    expect(pickI18n({ pt: 'Camiseta', en: 'T-shirt' }, 'en')).toBe('T-shirt');
  });

  it('ignores the preferred language when that translation is absent', () => {
    expect(pickI18n({ pt: 'Camiseta' }, 'en')).toBe('Camiseta');
  });

  it('returns an empty string rather than throwing on absent or junk input', () => {
    expect(pickI18n(undefined)).toBe('');
    expect(pickI18n(null)).toBe('');
    expect(pickI18n({})).toBe('');
    expect(pickI18n({ pt: '', es: '' })).toBe('');
    expect(pickI18n(42 as never)).toBe('');
  });
});

describe('parseMoney', () => {
  it('parses the decimal-string form the platform documents', () => {
    expect(parseMoney('79.90')).toBe(79.9);
    expect(parseMoney('0.00')).toBe(0);
    expect(parseMoney('1250.50')).toBe(1250.5);
  });

  it('accepts the number form the platform sometimes leaks', () => {
    expect(parseMoney(100)).toBe(100);
  });

  it('trims surrounding whitespace', () => {
    expect(parseMoney(' 12.50 ')).toBe(12.5);
  });

  it('collapses absent and unparseable money to 0', () => {
    expect(parseMoney(undefined)).toBe(0);
    expect(parseMoney(null)).toBe(0);
    expect(parseMoney('')).toBe(0);
    expect(parseMoney('   ')).toBe(0);
    expect(parseMoney('grátis')).toBe(0);
    expect(parseMoney(Number.NaN)).toBe(0);
    expect(parseMoney(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('parseMoneyOrNull', () => {
  it('distinguishes "zero" from "absent" — which is what the promo check needs', () => {
    expect(parseMoneyOrNull('0.00')).toBe(0);
    expect(parseMoneyOrNull('')).toBeNull();
    expect(parseMoneyOrNull(null)).toBeNull();
    expect(parseMoneyOrNull(undefined)).toBeNull();
    expect(parseMoneyOrNull('abc')).toBeNull();
  });
});

describe('toNuvemshopMoney', () => {
  it('renders a canonical number as the two-decimal string the platform wants', () => {
    expect(toNuvemshopMoney(79.9)).toBe('79.90');
    expect(toNuvemshopMoney(100)).toBe('100.00');
    expect(toNuvemshopMoney(0)).toBe('0.00');
  });

  it('is null for anything that is not a finite number', () => {
    expect(toNuvemshopMoney(null)).toBeNull();
    expect(toNuvemshopMoney(undefined)).toBeNull();
    expect(toNuvemshopMoney(Number.NaN)).toBeNull();
  });
});

describe('roundMoney', () => {
  it('kills float noise at the cent', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(79.9 * 3)).toBe(239.7);
    expect(roundMoney(1.005)).toBe(1.01);
  });
});

describe('parseDate', () => {
  it('parses an ISO instant', () => {
    expect(parseDate('2026-08-20T14:05:00Z')?.toISOString()).toBe(
      '2026-08-20T14:05:00.000Z',
    );
  });

  it('parses the offset form the platform actually sends', () => {
    expect(parseDate('2026-08-20T11:05:00-03:00')?.toISOString()).toBe(
      '2026-08-20T14:05:00.000Z',
    );
  });

  it('is null for absent or unparseable values instead of Invalid Date', () => {
    expect(parseDate(null)).toBeNull();
    expect(parseDate(undefined)).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate('0000-00-00')).toBeNull();
    expect(parseDate('ontem')).toBeNull();
  });
});

// --- Status translators ----------------------------------------------------

describe('mapProductStatus', () => {
  it('is ACTIVE for a visible product', () => {
    expect(mapProductStatus('visible', true)).toBe('ACTIVE');
    expect(mapProductStatus('VISIBLE', null)).toBe('ACTIVE');
    expect(mapProductStatus(null, true)).toBe('ACTIVE');
  });

  it('is ARCHIVED when the merchant explicitly hid it', () => {
    expect(mapProductStatus('hidden', false)).toBe('ARCHIVED');
    expect(mapProductStatus('hidden', null)).toBe('ARCHIVED');
  });

  it('is DRAFT for unlisted and for anything it does not recognise', () => {
    expect(mapProductStatus('unlisted', false)).toBe('DRAFT');
    expect(mapProductStatus('some_new_value', false)).toBe('DRAFT');
    expect(mapProductStatus(undefined, undefined)).toBe('DRAFT');
    expect(mapProductStatus(null, null)).toBe('DRAFT');
  });
});

describe('mapOrderStatus', () => {
  it.each([
    ['open', 'OPEN'],
    ['closed', 'CLOSED'],
    ['cancelled', 'CANCELLED'],
    // The platform spells it both ways depending on the endpoint.
    ['canceled', 'CANCELLED'],
    ['  CLOSED  ', 'CLOSED'],
  ])('maps %s -> %s', (raw, expected) => {
    expect(mapOrderStatus(raw)).toBe(expected);
  });

  it('falls back to OPEN — the database default — rather than throwing', () => {
    expect(mapOrderStatus('archived')).toBe('OPEN');
    expect(mapOrderStatus(undefined)).toBe('OPEN');
    expect(mapOrderStatus(null)).toBe('OPEN');
    expect(mapOrderStatus(7 as never)).toBe('OPEN');
  });
});

describe('mapPaymentStatus', () => {
  it.each([
    ['pending', 'PENDING'],
    ['authorized', 'AUTHORIZED'],
    ['paid', 'PAID'],
    ['partially_paid', 'PARTIALLY_PAID'],
    ['partially_refunded', 'PARTIALLY_REFUNDED'],
    ['refunded', 'REFUNDED'],
    ['voided', 'VOIDED'],
    ['abandoned', 'ABANDONED'],
    [' PAID ', 'PAID'],
  ])('maps %s -> %s', (raw, expected) => {
    expect(mapPaymentStatus(raw)).toBe(expected);
  });

  it('maps a status we have never seen to UNKNOWN instead of throwing', () => {
    // A new gateway state must not stop a sync, and must not be counted as
    // revenue by accident: UNKNOWN is excluded by isRevenueOrder().
    expect(mapPaymentStatus('chargeback')).toBe('UNKNOWN');
    expect(mapPaymentStatus('pix_expirado')).toBe('UNKNOWN');
    expect(mapPaymentStatus(undefined)).toBe('UNKNOWN');
    expect(mapPaymentStatus(null)).toBe('UNKNOWN');
    expect(mapPaymentStatus({} as never)).toBe('UNKNOWN');
  });
});

describe('mapFulfillmentStatus', () => {
  it.each([
    ['unpacked', 'UNPACKED'],
    ['partially_packed', 'PARTIALLY_PACKED'],
    ['packed', 'PACKED'],
    ['unshipped', 'UNSHIPPED'],
    ['partially_fulfilled', 'PARTIALLY_FULFILLED'],
    ['fulfilled', 'FULFILLED'],
    ['shipped', 'SHIPPED'],
    ['delivered', 'DELIVERED'],
  ])('maps %s -> %s', (raw, expected) => {
    expect(mapFulfillmentStatus(raw)).toBe(expected);
  });

  it('maps anything unrecognised to UNKNOWN', () => {
    expect(mapFulfillmentStatus('in_transit')).toBe('UNKNOWN');
    expect(mapFulfillmentStatus(undefined)).toBe('UNKNOWN');
    expect(mapFulfillmentStatus(null)).toBe('UNKNOWN');
  });
});

// --- Variants --------------------------------------------------------------

const SIZE_AND_COLOUR: NuvemshopI18nField[] = [{ pt: 'Tamanho' }, { pt: 'Cor' }];

function variantFixture(overrides: Partial<NuvemshopVariant> = {}): NuvemshopVariant {
  return {
    id: 9001,
    product_id: 1201,
    sku: 'CAM-IEMANJA-M',
    barcode: '7891234567890',
    price: '100.00',
    promotional_price: '79.90',
    cost: '42.00',
    stock: 12,
    stock_management: true,
    weight: '0.250',
    values: [
      { pt: 'M', es: 'M', en: 'M' },
      { pt: 'Azul Marinho', es: 'Azul Marino', en: 'Navy Blue' },
    ],
    position: 2,
    created_at: '2026-01-10T12:00:00Z',
    updated_at: '2026-02-01T09:30:00Z',
    ...overrides,
  };
}

describe('mapVariant', () => {
  it('maps a fully populated variant field by field', () => {
    expect(mapVariant(variantFixture(), 0, SIZE_AND_COLOUR)).toEqual({
      externalId: '9001',
      name: 'M / Azul Marinho',
      sku: 'CAM-IEMANJA-M',
      barcode: '7891234567890',
      price: 79.9,
      compareAtPrice: 100,
      costPrice: 42,
      stock: 12,
      stockManaged: true,
      weight: 0.25,
      position: 2,
      attributes: { Tamanho: 'M', Cor: 'Azul Marinho' },
      externalCreatedAt: new Date('2026-01-10T12:00:00Z'),
      externalUpdatedAt: new Date('2026-02-01T09:30:00Z'),
    });
  });

  describe('promotional pricing', () => {
    it('inverts the platform model: the promo becomes price, the list price becomes compareAtPrice', () => {
      const variant = mapVariant(
        variantFixture({ price: '100.00', promotional_price: '79.90' }),
      );
      expect(variant.price).toBe(79.9);
      expect(variant.compareAtPrice).toBe(100);
    });

    it('is not on sale when there is no promotional price', () => {
      const variant = mapVariant(variantFixture({ promotional_price: null }));
      expect(variant.price).toBe(100);
      expect(variant.compareAtPrice).toBeNull();
    });

    it('is not on sale when the promotional price is an empty string', () => {
      const variant = mapVariant(variantFixture({ promotional_price: '' }));
      expect(variant.price).toBe(100);
      expect(variant.compareAtPrice).toBeNull();
    });

    it('is not on sale when the promotional price equals the list price', () => {
      const variant = mapVariant(variantFixture({ promotional_price: '100.00' }));
      expect(variant.price).toBe(100);
      expect(variant.compareAtPrice).toBeNull();
    });

    it('ignores a promotional price of zero rather than pricing the item free', () => {
      const variant = mapVariant(variantFixture({ promotional_price: '0.00' }));
      expect(variant.price).toBe(100);
      expect(variant.compareAtPrice).toBeNull();
    });

    it('ignores a promotional price above the list price', () => {
      const variant = mapVariant(variantFixture({ promotional_price: '120.00' }));
      expect(variant.price).toBe(100);
      expect(variant.compareAtPrice).toBeNull();
    });
  });

  describe('stock', () => {
    it('reads an empty-string stock as untracked: null stock AND stockManaged false', () => {
      // An empty string is how Nuvemshop says "unlimited". Persisting 0 here
      // would show the whole catalog as out of stock.
      const variant = mapVariant(variantFixture({ stock: '' }));
      expect(variant.stock).toBeNull();
      expect(variant.stockManaged).toBe(false);
    });

    it('reads a null stock the same way', () => {
      const variant = mapVariant(variantFixture({ stock: null }));
      expect(variant.stock).toBeNull();
      expect(variant.stockManaged).toBe(false);
    });

    it('reads an absent stock the same way', () => {
      const variant = mapVariant(variantFixture({ stock: undefined }));
      expect(variant.stock).toBeNull();
      expect(variant.stockManaged).toBe(false);
    });

    it('keeps a genuine zero as zero — that variant really is sold out', () => {
      const variant = mapVariant(variantFixture({ stock: 0 }));
      expect(variant.stock).toBe(0);
      expect(variant.stockManaged).toBe(true);
    });

    it('parses the string form of a real quantity', () => {
      expect(mapVariant(variantFixture({ stock: '15' })).stock).toBe(15);
    });

    it('trusts stock_management: false even when a number is present', () => {
      const variant = mapVariant(
        variantFixture({ stock: 5, stock_management: false }),
      );
      expect(variant.stock).toBe(5);
      expect(variant.stockManaged).toBe(false);
    });

    it('assumes stock is managed when the flag is absent but a number is there', () => {
      const variant = mapVariant(
        variantFixture({ stock: 5, stock_management: undefined }),
      );
      expect(variant.stockManaged).toBe(true);
    });
  });

  describe('naming and position', () => {
    it('builds the label from the option values, joined with " / "', () => {
      expect(mapVariant(variantFixture()).name).toBe('M / Azul Marinho');
    });

    it('uses the single value alone when there is one option', () => {
      expect(mapVariant(variantFixture({ values: [{ pt: 'Único' }] })).name).toBe('Único');
    });

    it('is null — not an empty string — when the variant has no options', () => {
      expect(mapVariant(variantFixture({ values: null })).name).toBeNull();
      expect(mapVariant(variantFixture({ values: [] })).name).toBeNull();
    });

    it('falls back to the array index when the payload omits a position', () => {
      expect(mapVariant(variantFixture({ position: null }), 3).position).toBe(3);
      expect(mapVariant(variantFixture({ position: undefined })).position).toBe(0);
    });

    it('keeps an explicit position of zero', () => {
      expect(mapVariant(variantFixture({ position: 0 }), 7).position).toBe(0);
    });
  });

  describe('attributes', () => {
    it('pairs option names with values positionally', () => {
      expect(mapVariant(variantFixture(), 0, SIZE_AND_COLOUR).attributes).toEqual({
        Tamanho: 'M',
        Cor: 'Azul Marinho',
      });
    });

    it('is null when the parent did not send option names', () => {
      expect(mapVariant(variantFixture(), 0, null).attributes).toBeNull();
      expect(mapVariant(variantFixture(), 0, []).attributes).toBeNull();
      expect(mapVariant(variantFixture()).attributes).toBeNull();
    });

    it('drops pairs where either half is untranslatable', () => {
      const attributes = mapVariant(variantFixture(), 0, [
        { pt: 'Tamanho' },
        {},
      ]).attributes;
      expect(attributes).toEqual({ Tamanho: 'M' });
    });
  });

  it('survives a variant that is nothing but an id', () => {
    const variant = mapVariant({ id: 42 });
    expect(variant).toEqual({
      externalId: '42',
      name: null,
      sku: null,
      barcode: null,
      price: 0,
      compareAtPrice: null,
      costPrice: null,
      stock: null,
      stockManaged: false,
      weight: null,
      position: 0,
      attributes: null,
      externalCreatedAt: null,
      externalUpdatedAt: null,
    });
  });
});

// --- Products --------------------------------------------------------------

function productFixture(overrides: Partial<NuvemshopProduct> = {}): NuvemshopProduct {
  return {
    id: 1201,
    name: { pt: 'Camiseta Iemanjá', es: 'Remera Yemanyá', en: 'Iemanja Tee' },
    description: { pt: '<p>Algodão penteado 30.1</p>' },
    handle: { pt: 'camiseta-iemanja' },
    brand: 'Folha Rainha',
    tags: 'camiseta, umbanda ,  , iemanja',
    attributes: SIZE_AND_COLOUR,
    visibility: 'visible',
    published: true,
    free_shipping: false,
    requires_shipping: true,
    seo_title: { pt: 'Camiseta Iemanjá | Folha Rainha' },
    canonical_url: 'https://lojafolharainha.com.br/camiseta-iemanja',
    categories: [
      { id: 10, name: { pt: 'Camisetas' } },
      { id: 11, name: { es: 'Ropa' } },
    ],
    variants: [
      variantFixture({ id: 9001, position: 1 }),
      variantFixture({
        id: 9002,
        position: 2,
        sku: 'CAM-IEMANJA-G',
        promotional_price: null,
        values: [{ pt: 'G' }, { pt: 'Azul Marinho' }],
      }),
    ],
    images: [
      { id: 1, src: 'https://cdn.example/img-b.jpg', position: 2 },
      { id: 2, src: 'https://cdn.example/img-a.jpg', position: 1 },
      { id: 3, src: null, position: 3 },
    ],
    created_at: '2026-01-10T12:00:00Z',
    updated_at: '2026-02-01T09:30:00Z',
    ...overrides,
  };
}

describe('mapProduct', () => {
  it('maps a fully populated product', () => {
    const product = mapProduct(productFixture());

    expect(product.externalId).toBe('1201');
    expect(product.name).toBe('Camiseta Iemanjá');
    expect(product.description).toBe('<p>Algodão penteado 30.1</p>');
    expect(product.handle).toBe('camiseta-iemanja');
    expect(product.status).toBe('ACTIVE');
    expect(product.brand).toBe('Folha Rainha');
    expect(product.externalCreatedAt).toEqual(new Date('2026-01-10T12:00:00Z'));
    expect(product.externalUpdatedAt).toEqual(new Date('2026-02-01T09:30:00Z'));
  });

  it('splits tags, trims them and drops the empties', () => {
    expect(mapProduct(productFixture()).tags).toEqual([
      'camiseta',
      'umbanda',
      'iemanja',
    ]);
  });

  it('accepts the array form of tags too', () => {
    expect(
      mapProduct(productFixture({ tags: ['camiseta', ' santo daime '] })).tags,
    ).toEqual(['camiseta', 'santo daime']);
  });

  it('has no tags when the field is absent or junk', () => {
    expect(mapProduct(productFixture({ tags: null })).tags).toEqual([]);
    expect(mapProduct(productFixture({ tags: '' })).tags).toEqual([]);
    expect(mapProduct(productFixture({ tags: 42 as never })).tags).toEqual([]);
  });

  it('translates category names through the same i18n fallback', () => {
    expect(mapProduct(productFixture()).categories).toEqual(['Camisetas', 'Ropa']);
  });

  it('orders images by position and takes the first as the cover', () => {
    const product = mapProduct(productFixture());
    expect(product.images).toEqual([
      'https://cdn.example/img-a.jpg',
      'https://cdn.example/img-b.jpg',
    ]);
    expect(product.imageUrl).toBe('https://cdn.example/img-a.jpg');
  });

  it('has a null cover when there are no usable images', () => {
    expect(mapProduct(productFixture({ images: [] })).imageUrl).toBeNull();
    expect(mapProduct(productFixture({ images: null })).images).toEqual([]);
    expect(
      mapProduct(productFixture({ images: [{ id: 1, src: '   ' }] })).imageUrl,
    ).toBeNull();
  });

  it('passes the parent option names down so variants get labelled attributes', () => {
    const [first, second] = mapProduct(productFixture()).variants;
    expect(first.name).toBe('M / Azul Marinho');
    expect(first.attributes).toEqual({ Tamanho: 'M', Cor: 'Azul Marinho' });
    expect(second.name).toBe('G / Azul Marinho');
    expect(second.price).toBe(100);
    expect(second.compareAtPrice).toBeNull();
  });

  it('treats the creation date as the publication date when published_at is absent', () => {
    expect(mapProduct(productFixture()).publishedAt).toEqual(
      new Date('2026-01-10T12:00:00Z'),
    );
  });

  it('prefers an explicit published_at', () => {
    expect(
      mapProduct(productFixture({ published_at: '2026-03-01T00:00:00Z' })).publishedAt,
    ).toEqual(new Date('2026-03-01T00:00:00Z'));
  });

  it('has no publication date for an unpublished product', () => {
    expect(
      mapProduct(productFixture({ published: false, visibility: 'unlisted' })).publishedAt,
    ).toBeNull();
  });

  it('maps visibility to the canonical status', () => {
    expect(mapProduct(productFixture({ visibility: 'unlisted', published: false })).status).toBe(
      'DRAFT',
    );
    expect(mapProduct(productFixture({ visibility: 'hidden', published: false })).status).toBe(
      'ARCHIVED',
    );
  });

  it('carries platform-only facts into metadata, dropping the absent ones', () => {
    const metadata = mapProduct(productFixture()).metadata;
    expect(metadata).toEqual({
      visibility: 'visible',
      published: true,
      freeShipping: false,
      requiresShipping: true,
      seoTitle: 'Camiseta Iemanjá | Folha Rainha',
      canonicalUrl: 'https://lojafolharainha.com.br/camiseta-iemanja',
    });
    expect(metadata).not.toHaveProperty('seoDescription');
    expect(metadata).not.toHaveProperty('videoUrl');
  });

  it('survives a product that is nothing but an id', () => {
    const product = mapProduct({ id: 1 });

    expect(product).toEqual({
      externalId: '1',
      name: '',
      description: null,
      handle: null,
      status: 'DRAFT',
      brand: null,
      tags: [],
      categories: [],
      imageUrl: null,
      images: [],
      variants: [],
      publishedAt: null,
      externalCreatedAt: null,
      externalUpdatedAt: null,
      metadata: {},
    });
  });

  it('survives wrongly typed collections without throwing', () => {
    expect(() =>
      mapProduct({
        id: 2,
        variants: 'nope' as never,
        images: {} as never,
        categories: null,
        attributes: null,
      }),
    ).not.toThrow();
  });

  it('survives null entries inside its collections', () => {
    // One bad element must never kill the page — and with it the whole sync.
    const product = mapProduct({
      id: 3,
      variants: [null as never, variantFixture({ id: 9003 })],
      images: [null as never, { id: 1, src: 'https://cdn.example/ok.jpg', position: 1 }],
      categories: [null as never, { id: 10, name: { pt: 'Canecas' } }],
    });

    expect(product.variants.map((variant) => variant.externalId)).toEqual(['9003']);
    expect(product.images).toEqual(['https://cdn.example/ok.jpg']);
    expect(product.categories).toEqual(['Canecas']);
  });

  it('accepts a string id and keeps it as a string', () => {
    expect(mapProduct({ id: '1201' }).externalId).toBe('1201');
  });
});

// --- Discounts -------------------------------------------------------------

function couponFixture(overrides: Partial<NuvemshopCoupon> = {}): NuvemshopCoupon {
  return {
    id: 3301,
    code: 'MARIA10',
    type: 'percentage',
    value: '10.00',
    valid: true,
    used: 12,
    max_uses: 100,
    start_date: '2026-01-01T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
    min_price: '50.00',
    categories: [11, { id: 22, name: { pt: 'Canecas' } }],
    includes_shipping: false,
    first_consumer_purchase: true,
    combines_with_other_discounts: false,
    created_at: '2025-12-20T09:00:00Z',
    updated_at: '2026-08-01T09:00:00Z',
    ...overrides,
  };
}

describe('mapCouponType', () => {
  it('maps the three documented types', () => {
    expect(mapCouponType('percentage')).toBe('PERCENTAGE');
    expect(mapCouponType('absolute')).toBe('ABSOLUTE');
    expect(mapCouponType('shipping')).toBe('SHIPPING');
  });

  it('is case and whitespace insensitive', () => {
    expect(mapCouponType('  Percentage ')).toBe('PERCENTAGE');
    expect(mapCouponType('ABSOLUTE')).toBe('ABSOLUTE');
  });

  it('refuses to guess an unrecognised type', () => {
    // Misreading the type would misprice every commission on the coupon.
    expect(mapCouponType('buy_x_get_y')).toBe('UNKNOWN');
    expect(mapCouponType('')).toBe('UNKNOWN');
    expect(mapCouponType(null)).toBe('UNKNOWN');
    expect(mapCouponType(undefined)).toBe('UNKNOWN');
    expect(mapCouponType(7 as never)).toBe('UNKNOWN');
  });
});

describe('mapCoupon', () => {
  it('maps a fully populated percentage coupon', () => {
    expect(mapCoupon(couponFixture())).toEqual({
      externalId: '3301',
      code: 'MARIA10',
      type: 'PERCENTAGE',
      // 10 here is ten percent, not ten reais — the type is what says which.
      value: 10,
      isValid: true,
      maxUses: 100,
      usedCount: 12,
      startsAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2026-12-31T23:59:59Z'),
      minPrice: 50,
      externalCreatedAt: new Date('2025-12-20T09:00:00Z'),
      externalUpdatedAt: new Date('2026-08-01T09:00:00Z'),
      metadata: {
        includesShipping: false,
        firstConsumerPurchase: true,
        combinesWithOtherDiscounts: false,
        categories: ['11', '22'],
      },
    });
  });

  it('maps an absolute coupon, whose value is money', () => {
    const coupon = mapCoupon(couponFixture({ type: 'absolute', value: '25.50' }));
    expect(coupon.type).toBe('ABSOLUTE');
    expect(coupon.value).toBe(25.5);
  });

  it('maps a free-shipping coupon', () => {
    const coupon = mapCoupon(
      couponFixture({ type: 'shipping', value: null, includes_shipping: true }),
    );
    expect(coupon.type).toBe('SHIPPING');
    expect(coupon.value).toBe(0);
    expect(coupon.metadata).toMatchObject({ includesShipping: true });
  });

  it('keeps an unknown type instead of falling back to a real one', () => {
    expect(mapCoupon(couponFixture({ type: 'progressive' })).type).toBe('UNKNOWN');
  });

  describe('validity', () => {
    it('is invalid only when the platform explicitly says so', () => {
      expect(mapCoupon(couponFixture({ valid: false })).isValid).toBe(false);
    });

    it('assumes valid when the field was trimmed from the payload', () => {
      // Absent means the platform did not send it, not that the code is dead.
      expect(mapCoupon(couponFixture({ valid: undefined })).isValid).toBe(true);
      expect(mapCoupon(couponFixture({ valid: null })).isValid).toBe(true);
    });
  });

  describe('counters', () => {
    it('reads null max_uses as unlimited redemptions', () => {
      expect(mapCoupon(couponFixture({ max_uses: null })).maxUses).toBeNull();
    });

    it('accepts the string form of both counters', () => {
      const coupon = mapCoupon(couponFixture({ used: '12', max_uses: '100' }));
      expect(coupon.usedCount).toBe(12);
      expect(coupon.maxUses).toBe(100);
    });

    it('keeps a never-used coupon at zero rather than null', () => {
      expect(mapCoupon(couponFixture({ used: 0 })).usedCount).toBe(0);
    });
  });

  describe('minimum order value', () => {
    it('distinguishes "no minimum" from "a minimum of zero"', () => {
      expect(mapCoupon(couponFixture({ min_price: null })).minPrice).toBeNull();
      expect(mapCoupon(couponFixture({ min_price: '0.00' })).minPrice).toBe(0);
    });
  });

  describe('categories', () => {
    it('accepts bare ids as well as the whole category objects', () => {
      expect(mapCoupon(couponFixture({ categories: [11, '22'] })).metadata).toMatchObject({
        categories: ['11', '22'],
      });
    });

    it('leaves the key out entirely when the coupon is storewide', () => {
      expect(mapCoupon(couponFixture({ categories: [] })).metadata).not.toHaveProperty(
        'categories',
      );
      expect(mapCoupon(couponFixture({ categories: null })).metadata).not.toHaveProperty(
        'categories',
      );
    });

    it('drops an unusable entry instead of emitting a null id', () => {
      expect(
        mapCoupon(couponFixture({ categories: [null as never, { id: 22 }] })).metadata,
      ).toMatchObject({ categories: ['22'] });
    });
  });

  it('survives a coupon that is nothing but an id', () => {
    expect(mapCoupon({ id: 3301 })).toEqual({
      externalId: '3301',
      code: '',
      type: 'UNKNOWN',
      value: 0,
      isValid: true,
      maxUses: null,
      usedCount: null,
      startsAt: null,
      endsAt: null,
      minPrice: null,
      externalCreatedAt: null,
      externalUpdatedAt: null,
      metadata: {},
    });
  });

  it('trims the code, which is what a partner link is matched on', () => {
    expect(mapCoupon(couponFixture({ code: '  MARIA10  ' })).code).toBe('MARIA10');
    expect(mapCoupon(couponFixture({ code: '   ' })).code).toBe('');
  });
});

// --- Payments --------------------------------------------------------------

describe('mapPaymentMethodKind', () => {
  it('names the Brazilian methods the fee rules are written against', () => {
    expect(mapPaymentMethodKind({ method: 'pix' })).toBe('PIX');
    expect(mapPaymentMethodKind({ method: 'credit_card' })).toBe('CREDIT_CARD');
    expect(mapPaymentMethodKind({ method: 'credit' })).toBe('CREDIT_CARD');
    expect(mapPaymentMethodKind({ method: 'debit_card' })).toBe('DEBIT_CARD');
    expect(mapPaymentMethodKind({ method: 'debit' })).toBe('DEBIT_CARD');
    expect(mapPaymentMethodKind({ method: 'boleto' })).toBe('BOLETO');
    expect(mapPaymentMethodKind({ method: 'ticket' })).toBe('BOLETO');
    expect(mapPaymentMethodKind({ method: 'wallet' })).toBe('WALLET');
    expect(mapPaymentMethodKind({ method: 'mercadopago_wallet' })).toBe('WALLET');
    expect(mapPaymentMethodKind({ method: 'pagseguro_wallet' })).toBe('WALLET');
    expect(mapPaymentMethodKind({ method: 'bank_transfer' })).toBe('BANK_TRANSFER');
    expect(mapPaymentMethodKind({ method: 'transfer' })).toBe('BANK_TRANSFER');
    expect(mapPaymentMethodKind({ method: 'cash' })).toBe('CASH');
    expect(mapPaymentMethodKind({ method: 'money' })).toBe('CASH');
  });

  it('normalises spacing, case and punctuation', () => {
    expect(mapPaymentMethodKind({ method: 'Credit Card' })).toBe('CREDIT_CARD');
    expect(mapPaymentMethodKind({ method: 'CREDIT-CARD' })).toBe('CREDIT_CARD');
    expect(mapPaymentMethodKind({ method: '  Bank.Transfer  ' })).toBe('BANK_TRANSFER');
    expect(mapPaymentMethodKind({ method: 'PIX' })).toBe('PIX');
  });

  it('reads a gateway-prefixed method segment by segment', () => {
    expect(mapPaymentMethodKind({ method: 'pagseguro_boleto' })).toBe('BOLETO');
    expect(mapPaymentMethodKind({ method: 'mercado_pago_pix' })).toBe('PIX');
  });

  it('falls back to the gateway for an order with no payment details', () => {
    // Manual and offline orders arrive with nothing but a gateway slug.
    expect(mapPaymentMethodKind(null, 'pix')).toBe('PIX');
    expect(mapPaymentMethodKind(undefined, 'pagseguro_boleto')).toBe('BOLETO');
    expect(mapPaymentMethodKind({ method: '   ' }, 'cash')).toBe('CASH');
  });

  it('prefers the payment details over the gateway', () => {
    expect(mapPaymentMethodKind({ method: 'pix' }, 'boleto')).toBe('PIX');
  });

  it('is OTHER for anything it cannot name confidently', () => {
    // The fee engine matches on this value, so a guess would misprice profit.
    expect(mapPaymentMethodKind({ method: 'criptomoeda' })).toBe('OTHER');
    expect(mapPaymentMethodKind(null, 'pagarme')).toBe('OTHER');
    expect(mapPaymentMethodKind(null, null)).toBe('OTHER');
    expect(mapPaymentMethodKind(undefined, undefined)).toBe('OTHER');
    expect(mapPaymentMethodKind({ method: null }, '   ')).toBe('OTHER');
    expect(mapPaymentMethodKind({ method: 3 as never })).toBe('OTHER');
  });
});

describe('mapOrderCoupons', () => {
  it('is empty when the order carried no coupon list', () => {
    expect(mapOrderCoupons(undefined, 20)).toEqual([]);
    expect(mapOrderCoupons(null, 20)).toEqual([]);
    expect(mapOrderCoupons([], 20)).toEqual([]);
    expect(mapOrderCoupons('MARIA10' as never, 20)).toEqual([]);
  });

  it('gives the whole discount to a lone coupon', () => {
    expect(mapOrderCoupons(['MARIA10'], 20)).toEqual([
      { code: 'MARIA10', externalId: null, discountAmount: 20 },
    ]);
  });

  it('splits evenly between stacked codes', () => {
    expect(mapOrderCoupons(['MARIA10', 'FRETEGRATIS'], 20)).toEqual([
      { code: 'MARIA10', externalId: null, discountAmount: 10 },
      { code: 'FRETEGRATIS', externalId: null, discountAmount: 10 },
    ]);
  });

  it('lands the rounding remainder on the first coupon so the parts add up', () => {
    const coupons = mapOrderCoupons(['A', 'B', 'C'], 20);
    expect(coupons.map((coupon) => coupon.discountAmount)).toEqual([6.66, 6.67, 6.67]);
    expect(roundMoney(coupons.reduce((sum, coupon) => sum + coupon.discountAmount, 0))).toBe(
      20,
    );
  });

  it('keeps the platform id when the list carries the coupon objects', () => {
    expect(mapOrderCoupons([{ id: 3301, code: 'MARIA10' }], 20)).toEqual([
      { code: 'MARIA10', externalId: '3301', discountAmount: 20 },
    ]);
  });

  it('prefers a per-coupon amount the payload happened to carry', () => {
    expect(
      mapOrderCoupons(
        [
          { id: 3301, code: 'MARIA10', amount: '12.00' },
          { id: 3302, code: 'FRETEGRATIS', discount: '8.00' },
        ],
        20,
      ),
    ).toEqual([
      { code: 'MARIA10', externalId: '3301', discountAmount: 12 },
      { code: 'FRETEGRATIS', externalId: '3302', discountAmount: 8 },
    ]);
  });

  it('falls back to the even split when only some entries carry an amount', () => {
    // A partial set leaves the rest with no honest way to share what is left.
    expect(
      mapOrderCoupons(
        [{ id: 3301, code: 'MARIA10', amount: '12.00' }, { id: 3302, code: 'FRETEGRATIS' }],
        20,
      ),
    ).toEqual([
      { code: 'MARIA10', externalId: '3301', discountAmount: 10 },
      { code: 'FRETEGRATIS', externalId: '3302', discountAmount: 10 },
    ]);
  });

  it('keeps an object entry that has an id but no code', () => {
    expect(mapOrderCoupons([{ id: 3301 }], 20)).toEqual([
      { code: '', externalId: '3301', discountAmount: 20 },
    ]);
  });

  it('drops entries that identify nothing, and shares among what is left', () => {
    expect(mapOrderCoupons(['  ', null as never, {}, 'MARIA10'], 20)).toEqual([
      { code: 'MARIA10', externalId: null, discountAmount: 20 },
    ]);
  });

  it('records zero for every coupon when the order recorded no coupon discount', () => {
    expect(mapOrderCoupons(['MARIA10', 'FRETEGRATIS'], 0)).toEqual([
      { code: 'MARIA10', externalId: null, discountAmount: 0 },
      { code: 'FRETEGRATIS', externalId: null, discountAmount: 0 },
    ]);
  });
});

// --- Orders ----------------------------------------------------------------

function orderFixture(overrides: Partial<NuvemshopOrder> = {}): NuvemshopOrder {
  return {
    id: 5501,
    number: 1042,
    token: 'tok_a1b2c3',
    status: 'closed',
    payment_status: 'paid',
    shipping_status: 'delivered',
    total: '289.70',
    subtotal: '259.70',
    discount: '20.00',
    shipping: '50.00',
    tax: '0.00',
    currency: 'BRL',
    contact_name: 'Maria Oliveira',
    contact_email: 'maria@example.com',
    contact_phone: '(11) 98765-4321',
    gateway: 'pagseguro',
    gateway_name: 'PagSeguro',
    payment_details: {
      method: 'credit_card',
      credit_card_company: 'visa',
      installments: '3',
    },
    shipping_option: 'PAC',
    shipping_option_code: 'correios-pac',
    shipping_address: {
      city: 'São Paulo',
      province: 'SP',
      zipcode: '01310-000',
      country: 'BR',
    },
    shipping_tracking_number: 'BR123456789BR',
    shipping_tracking_url: 'https://rastreio.example/BR123456789BR',
    note: 'Entregar após as 14h.',
    products: [
      {
        id: 77001,
        product_id: 1201,
        variant_id: 9001,
        name: { pt: 'Camiseta Iemanjá' },
        price: '79.90',
        quantity: 2,
        sku: 'CAM-IEMANJA-M',
        image: { id: 2, src: 'https://cdn.example/img-a.jpg' },
        variant_values: [{ pt: 'M' }, { pt: 'Azul Marinho' }],
      },
      {
        id: 77002,
        product_id: 1310,
        variant_id: 9310,
        name: 'Caneca Ogum',
        price: '99.90',
        quantity: '1',
        sku: 'CAN-OGUM-UN',
        image: 'https://cdn.example/caneca.jpg',
        variant_values: 'Único',
      },
    ],
    customer: { id: 7001, name: 'Maria Oliveira', email: 'maria@example.com' },
    created_at: '2026-08-20T14:05:00Z',
    updated_at: '2026-08-22T10:00:00Z',
    paid_at: '2026-08-20T14:10:00Z',
    completed_at: '2026-08-22T10:00:00Z',
    ...overrides,
  };
}

describe('mapOrderItem', () => {
  it('maps a line item and derives the total from price x quantity', () => {
    const raw = orderFixture().products![0];
    expect(mapOrderItem(raw)).toEqual({
      externalId: '77001',
      externalProductId: '1201',
      externalVariantId: '9001',
      name: 'Camiseta Iemanjá',
      variantName: 'M / Azul Marinho',
      sku: 'CAM-IEMANJA-M',
      imageUrl: 'https://cdn.example/img-a.jpg',
      unitPrice: 79.9,
      quantity: 2,
      total: 159.8,
    });
  });

  it('accepts the plain-URL form of the image and the string form of variant_values', () => {
    const item = mapOrderItem(orderFixture().products![1]);
    expect(item.imageUrl).toBe('https://cdn.example/caneca.jpg');
    expect(item.variantName).toBe('Único');
    expect(item.quantity).toBe(1);
  });

  it('rounds the derived total to the cent', () => {
    const item = mapOrderItem({ price: '19.99', quantity: 3 });
    expect(item.total).toBe(59.97);
  });

  it('has a null variant name when there is nothing to build one from', () => {
    expect(mapOrderItem({ variant_values: null }).variantName).toBeNull();
    expect(mapOrderItem({ variant_values: [] }).variantName).toBeNull();
    expect(mapOrderItem({ variant_values: '   ' }).variantName).toBeNull();
  });

  it('has a null image when the object carries no src', () => {
    expect(mapOrderItem({ image: { id: 1, src: null } }).imageUrl).toBeNull();
    expect(mapOrderItem({ image: '   ' }).imageUrl).toBeNull();
    expect(mapOrderItem({ image: null }).imageUrl).toBeNull();
  });

  it('survives an empty line item', () => {
    expect(mapOrderItem({})).toEqual({
      externalId: null,
      externalProductId: null,
      externalVariantId: null,
      name: '',
      variantName: null,
      sku: null,
      imageUrl: null,
      unitPrice: 0,
      quantity: 0,
      total: 0,
    });
  });
});

describe('mapOrder', () => {
  it('maps a fully populated order', () => {
    const order = mapOrder(orderFixture());

    expect(order.externalId).toBe('5501');
    expect(order.number).toBe(1042);
    expect(order.externalCustomerId).toBe('7001');
    expect(order.contactName).toBe('Maria Oliveira');
    expect(order.contactEmail).toBe('maria@example.com');
    expect(order.contactPhone).toBe('(11) 98765-4321');
    expect(order.status).toBe('CLOSED');
    expect(order.paymentStatus).toBe('PAID');
    expect(order.fulfillmentStatus).toBe('DELIVERED');
    expect(order.subtotal).toBe(259.7);
    expect(order.discount).toBe(20);
    expect(order.shipping).toBe(50);
    expect(order.tax).toBe(0);
    expect(order.total).toBe(289.7);
    expect(order.currency).toBe('BRL');
    expect(order.paymentMethod).toBe('credit_card');
    expect(order.shippingMethod).toBe('PAC');
    expect(order.shippingCity).toBe('São Paulo');
    expect(order.shippingState).toBe('SP');
    expect(order.shippingZip).toBe('01310-000');
    expect(order.shippingCountry).toBe('BR');
    expect(order.trackingNumber).toBe('BR123456789BR');
    expect(order.items).toHaveLength(2);
  });

  it('prefers the human-readable gateway name and keeps the code in metadata', () => {
    const order = mapOrder(orderFixture());
    expect(order.gateway).toBe('PagSeguro');
    expect(order.metadata).toMatchObject({
      gatewayCode: 'pagseguro',
      creditCardCompany: 'visa',
      installments: 3,
      trackingUrl: 'https://rastreio.example/BR123456789BR',
      note: 'Entregar após as 14h.',
      token: 'tok_a1b2c3',
    });
  });

  it('falls back to the gateway code when there is no display name', () => {
    expect(mapOrder(orderFixture({ gateway_name: null })).gateway).toBe('pagseguro');
  });

  it('reads the lifecycle timestamps, using completed_at when closed_at is absent', () => {
    const order = mapOrder(orderFixture());
    expect(order.placedAt).toEqual(new Date('2026-08-20T14:05:00Z'));
    expect(order.paidAt).toEqual(new Date('2026-08-20T14:10:00Z'));
    expect(order.closedAt).toEqual(new Date('2026-08-22T10:00:00Z'));
    expect(order.cancelledAt).toBeNull();
  });

  it('prefers an explicit closed_at over completed_at', () => {
    expect(
      mapOrder(orderFixture({ closed_at: '2026-08-21T08:00:00Z' })).closedAt,
    ).toEqual(new Date('2026-08-21T08:00:00Z'));
  });

  describe('placedAt is never null — it is the axis every metric buckets by', () => {
    it('falls back to updated_at when created_at is missing', () => {
      expect(
        mapOrder(orderFixture({ created_at: null })).placedAt,
      ).toEqual(new Date('2026-08-22T10:00:00Z'));
    });

    it('falls back to the epoch, not to today, for an unusable payload', () => {
      // Dating a malformed order "now" would silently inflate the live period.
      const order = mapOrder(orderFixture({ created_at: 'lixo', updated_at: null }));
      expect(order.placedAt.getTime()).toBe(0);
    });
  });

  describe('shipping cost', () => {
    it('uses shipping_cost_customer when shipping is absent', () => {
      expect(
        mapOrder(orderFixture({ shipping: null, shipping_cost_customer: '25.00' }))
          .shipping,
      ).toBe(25);
    });

    it('keeps an explicit free shipping of 0 rather than falling through', () => {
      expect(
        mapOrder(orderFixture({ shipping: '0.00', shipping_cost_customer: '30.00' }))
          .shipping,
      ).toBe(0);
    });
  });

  describe('contact details', () => {
    it('falls back to the customer record when the order has no contact fields', () => {
      const order = mapOrder(
        orderFixture({ contact_name: null, contact_email: '  ', contact_phone: null }),
      );
      expect(order.contactName).toBe('Maria Oliveira');
      expect(order.contactEmail).toBe('maria@example.com');
      expect(order.contactPhone).toBeNull();
    });

    it('has no customer link for a guest checkout', () => {
      expect(mapOrder(orderFixture({ customer: null })).externalCustomerId).toBeNull();
    });
  });

  describe('unknown statuses', () => {
    it('maps an unrecognised payment status to UNKNOWN instead of throwing', () => {
      const order = mapOrder(
        orderFixture({
          status: 'archived',
          payment_status: 'chargeback',
          shipping_status: 'in_transit',
        }),
      );
      expect(order.status).toBe('OPEN');
      expect(order.paymentStatus).toBe('UNKNOWN');
      expect(order.fulfillmentStatus).toBe('UNKNOWN');
    });
  });

  it('survives an order that is nothing but an id', () => {
    const order = mapOrder({ id: 1 });

    expect(order.externalId).toBe('1');
    expect(order.number).toBe(0);
    expect(order.externalCustomerId).toBeNull();
    expect(order.contactName).toBeNull();
    expect(order.status).toBe('OPEN');
    expect(order.paymentStatus).toBe('UNKNOWN');
    expect(order.fulfillmentStatus).toBe('UNKNOWN');
    expect(order.subtotal).toBe(0);
    expect(order.discount).toBe(0);
    expect(order.shipping).toBe(0);
    expect(order.tax).toBe(0);
    expect(order.total).toBe(0);
    expect(order.currency).toBe('BRL');
    expect(order.items).toEqual([]);
    expect(order.placedAt.getTime()).toBe(0);
    expect(order.paidAt).toBeNull();
    expect(order.cancelledAt).toBeNull();
    expect(order.closedAt).toBeNull();
    expect(order.metadata).toEqual({});
  });

  it('survives a null entry in the line-item array', () => {
    const order = mapOrder({
      id: 2,
      products: [null as never, { id: 1, name: 'Caneca', price: '10.00', quantity: 1 }],
    });
    expect(order.items).toHaveLength(1);
    expect(order.items[0].name).toBe('Caneca');
  });

  describe('payment fingerprint', () => {
    it('carries the brand and instalment count the fee rules match on', () => {
      const order = mapOrder(orderFixture());
      expect(order.paymentMethodKind).toBe('CREDIT_CARD');
      expect(order.cardBrand).toBe('visa');
      expect(order.installments).toBe(3);
    });

    it('leaves brand and instalments null when the payment was not a card', () => {
      const order = mapOrder(
        orderFixture({ payment_details: { method: 'pix' }, gateway: 'mercadopago' }),
      );
      expect(order.paymentMethodKind).toBe('PIX');
      expect(order.cardBrand).toBeNull();
      expect(order.installments).toBeNull();
    });

    it('reads the machine slug rather than the merchant-facing gateway name', () => {
      const order = mapOrder(
        orderFixture({
          payment_details: null,
          gateway: 'pagseguro_boleto',
          gateway_name: 'Boleto Bancário',
        }),
      );
      expect(order.paymentMethodKind).toBe('BOLETO');
      expect(order.paymentMethod).toBeNull();
    });

    it('is OTHER when the slug names only the acquirer', () => {
      const order = mapOrder(
        orderFixture({ payment_details: null, gateway: 'pagarme', gateway_name: 'Pagar.me' }),
      );
      expect(order.paymentMethodKind).toBe('OTHER');
    });

    it('has no payment fingerprint at all on an order that is nothing but an id', () => {
      const order = mapOrder({ id: 1 });
      expect(order.paymentMethodKind).toBe('OTHER');
      expect(order.paymentMethod).toBeNull();
      expect(order.cardBrand).toBeNull();
      expect(order.installments).toBeNull();
      expect(order.gateway).toBeNull();
    });
  });

  describe('discounts', () => {
    it('splits the coupon and gateway shares out of the total discount', () => {
      const order = mapOrder(
        orderFixture({
          discount: '25.00',
          discount_coupon: '20.00',
          discount_gateway: '5.00',
        }),
      );
      expect(order.discount).toBe(25);
      expect(order.discountCoupon).toBe(20);
      expect(order.discountGateway).toBe(5);
    });

    it('never infers a coupon share from the order total', () => {
      // A guessed base would pay a partner a commission they never earned.
      const order = mapOrder(orderFixture({ discount: '20.00' }));
      expect(order.discount).toBe(20);
      expect(order.discountCoupon).toBe(0);
      expect(order.discountGateway).toBe(0);
      expect(order.coupons).toEqual([]);
    });

    it('keeps the automatic promotion apart from the coupon share', () => {
      // Nobody typed a code for a storewide sale, so it earns nobody anything.
      const order = mapOrder(
        orderFixture({
          discount: '30.00',
          discount_coupon: '20.00',
          promotional_discount: { total_discount_amount: '10.00' },
        }),
      );
      expect(order.discountCoupon).toBe(20);
      expect(order.metadata).toMatchObject({ promotionalDiscount: 10 });
    });
  });

  describe('coupons', () => {
    it('is empty when no code was used', () => {
      expect(mapOrder(orderFixture()).coupons).toEqual([]);
      expect(mapOrder(orderFixture({ coupon: [] })).coupons).toEqual([]);
    });

    it('accepts the list-of-strings form', () => {
      const order = mapOrder(
        orderFixture({ coupon: ['MARIA10'], discount_coupon: '20.00' }),
      );
      expect(order.coupons).toEqual([
        { code: 'MARIA10', externalId: null, discountAmount: 20 },
      ]);
    });

    it('accepts the list-of-objects form and keeps the platform id', () => {
      const order = mapOrder(
        orderFixture({
          coupon: [{ id: 3301, code: 'MARIA10', type: 'percentage' }],
          discount_coupon: '20.00',
        }),
      );
      expect(order.coupons).toEqual([
        { code: 'MARIA10', externalId: '3301', discountAmount: 20 },
      ]);
    });

    it('splits the recorded coupon discount between stacked codes', () => {
      const order = mapOrder(
        orderFixture({
          coupon: [{ id: 3301, code: 'MARIA10' }, 'FRETEGRATIS'],
          discount_coupon: '20.00',
        }),
      );
      expect(order.coupons).toEqual([
        { code: 'MARIA10', externalId: '3301', discountAmount: 10 },
        { code: 'FRETEGRATIS', externalId: null, discountAmount: 10 },
      ]);
    });

    it('keeps the shares adding back up to discountCoupon', () => {
      const order = mapOrder(
        orderFixture({ coupon: ['A', 'B', 'C'], discount_coupon: '20.00' }),
      );
      const total = order.coupons.reduce((sum, coupon) => sum + coupon.discountAmount, 0);
      expect(roundMoney(total)).toBe(order.discountCoupon);
    });
  });
});

// --- Customers -------------------------------------------------------------

function customerFixture(overrides: Partial<NuvemshopCustomer> = {}): NuvemshopCustomer {
  return {
    id: 7001,
    name: 'Maria Oliveira',
    email: 'maria@example.com',
    phone: null,
    identification: '123.456.789-09',
    note: '   ',
    default_address: null,
    addresses: [
      {
        city: 'Rio de Janeiro',
        province: 'RJ',
        country: 'BR',
        phone: '(21) 99999-0000',
      },
    ],
    total_spent: '1250.50',
    total_spent_currency: 'BRL',
    last_order_id: 5501,
    active: true,
    accepts_marketing: false,
    created_at: '2025-11-02T08:00:00Z',
    updated_at: '2026-08-20T14:05:00Z',
    ...overrides,
  };
}

describe('mapCustomer', () => {
  it('maps a fully populated customer', () => {
    expect(mapCustomer(customerFixture())).toEqual({
      externalId: '7001',
      name: 'Maria Oliveira',
      email: 'maria@example.com',
      // Falls back to the address phone when the customer record has none.
      phone: '(21) 99999-0000',
      document: '123.456.789-09',
      note: null,
      acceptsMarketing: false,
      isActive: true,
      city: 'Rio de Janeiro',
      state: 'RJ',
      country: 'BR',
      externalCreatedAt: new Date('2025-11-02T08:00:00Z'),
      externalUpdatedAt: new Date('2026-08-20T14:05:00Z'),
      metadata: {
        totalSpent: 1250.5,
        totalSpentCurrency: 'BRL',
        lastOrderId: '5501',
      },
    });
  });

  it('prefers the default address over the first of the list', () => {
    const customer = mapCustomer(
      customerFixture({
        default_address: { city: 'Salvador', province: 'BA', country: 'BR' },
      }),
    );
    expect(customer.city).toBe('Salvador');
    expect(customer.state).toBe('BA');
  });

  it('reads the marketing and active flags conservatively', () => {
    expect(mapCustomer(customerFixture({ accepts_marketing: true })).acceptsMarketing).toBe(
      true,
    );
    // Absent means "did not opt in", but absent does NOT mean deactivated.
    expect(
      mapCustomer(customerFixture({ accepts_marketing: undefined })).acceptsMarketing,
    ).toBe(false);
    expect(mapCustomer(customerFixture({ active: false })).isActive).toBe(false);
    expect(mapCustomer(customerFixture({ active: undefined })).isActive).toBe(true);
  });

  it('survives a customer that is nothing but an id', () => {
    expect(mapCustomer({ id: 9 })).toEqual({
      externalId: '9',
      name: '',
      email: null,
      phone: null,
      document: null,
      note: null,
      acceptsMarketing: false,
      isActive: true,
      city: null,
      state: null,
      country: null,
      externalCreatedAt: null,
      externalUpdatedAt: null,
      metadata: {},
    });
  });

  it('survives an empty address list', () => {
    expect(() =>
      mapCustomer(customerFixture({ addresses: [], default_address: null })),
    ).not.toThrow();
    expect(
      mapCustomer(customerFixture({ addresses: [], default_address: null })).city,
    ).toBeNull();
  });
});

// --- Store -----------------------------------------------------------------

describe('mapStore', () => {
  const store: NuvemshopStore = {
    id: 3344,
    name: { pt: 'Loja Folha Rainha' },
    url: 'https://lojafolharainha.com.br',
    domain: null,
    email: null,
    contact_email: 'contato@lojafolharainha.com.br',
    main_language: 'pt',
    languages: ['pt'],
    country: 'BR',
    main_currency: 'BRL',
    currencies: ['BRL'],
    logo: 'https://cdn.example/logo.png',
    plan_name: 'evolution',
    business_name: 'JK Enterprises',
  };

  it('maps a fully populated store', () => {
    expect(mapStore(store)).toEqual({
      externalId: '3344',
      name: 'Loja Folha Rainha',
      domain: 'https://lojafolharainha.com.br',
      email: 'contato@lojafolharainha.com.br',
      currency: 'BRL',
      country: 'BR',
      language: 'pt',
      // The platform exposes no store timezone; the Store row keeps its default.
      timezone: null,
      logoUrl: 'https://cdn.example/logo.png',
      metadata: {
        planName: 'evolution',
        businessName: 'JK Enterprises',
        languages: ['pt'],
        currencies: ['BRL'],
      },
    });
  });

  it('falls back to Brazilian defaults for a bare payload', () => {
    expect(mapStore({ id: 1 })).toEqual({
      externalId: '1',
      name: '',
      domain: null,
      email: null,
      currency: 'BRL',
      country: 'BR',
      language: 'pt',
      timezone: null,
      logoUrl: null,
      metadata: {},
    });
  });

  it('uses the first currency of the list when there is no main currency', () => {
    expect(
      mapStore({ id: 1, main_currency: null, currencies: ['ARS', 'BRL'] }).currency,
    ).toBe('ARS');
  });
});
