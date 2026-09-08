import {
  FULFILLMENT_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PRODUCT_STATUSES,
  resolveStockLevel,
  type StockLevel,
} from './entities';

/**
 * `resolveStockLevel` is the only behaviour in the entity module, and both the
 * inventory list and the product list classify rows with it. If its boundaries
 * move, the "estoque baixo" chip silently starts counting different variants.
 */
describe('resolveStockLevel', () => {
  const THRESHOLD = 5;

  describe('untracked', () => {
    it('is UNTRACKED when the platform does not manage stock, whatever the number says', () => {
      expect(resolveStockLevel(42, false, THRESHOLD)).toBe('UNTRACKED');
      expect(resolveStockLevel(0, false, THRESHOLD)).toBe('UNTRACKED');
      expect(resolveStockLevel(null, false, THRESHOLD)).toBe('UNTRACKED');
    });

    it('is UNTRACKED when stock is null even though management is on', () => {
      expect(resolveStockLevel(null, true, THRESHOLD)).toBe('UNTRACKED');
    });

    it('never reports UNTRACKED as out of stock — an unlimited variant is sellable', () => {
      expect(resolveStockLevel(null, false, THRESHOLD)).not.toBe('OUT_OF_STOCK');
    });
  });

  describe('boundaries around the threshold', () => {
    it('zero is OUT_OF_STOCK', () => {
      expect(resolveStockLevel(0, true, THRESHOLD)).toBe('OUT_OF_STOCK');
    });

    it('negative stock (oversold) is OUT_OF_STOCK, not LOW_STOCK', () => {
      expect(resolveStockLevel(-1, true, THRESHOLD)).toBe('OUT_OF_STOCK');
      expect(resolveStockLevel(-30, true, THRESHOLD)).toBe('OUT_OF_STOCK');
    });

    it('one unit is LOW_STOCK', () => {
      expect(resolveStockLevel(1, true, THRESHOLD)).toBe('LOW_STOCK');
    });

    it('exactly at the threshold is LOW_STOCK — the boundary is inclusive', () => {
      expect(resolveStockLevel(THRESHOLD, true, THRESHOLD)).toBe('LOW_STOCK');
    });

    it('one above the threshold is IN_STOCK', () => {
      expect(resolveStockLevel(THRESHOLD + 1, true, THRESHOLD)).toBe('IN_STOCK');
    });

    it('walks the whole boundary in one sweep', () => {
      const levels = [0, 1, 2, 3, 4, 5, 6, 7].map((stock) =>
        resolveStockLevel(stock, true, THRESHOLD),
      );
      expect(levels).toEqual([
        'OUT_OF_STOCK',
        'LOW_STOCK',
        'LOW_STOCK',
        'LOW_STOCK',
        'LOW_STOCK',
        'LOW_STOCK',
        'IN_STOCK',
        'IN_STOCK',
      ] satisfies StockLevel[]);
    });
  });

  describe('threshold edge values', () => {
    it('with a threshold of 0 there is no LOW_STOCK band at all', () => {
      expect(resolveStockLevel(0, true, 0)).toBe('OUT_OF_STOCK');
      expect(resolveStockLevel(1, true, 0)).toBe('IN_STOCK');
    });

    it('honours a large threshold', () => {
      expect(resolveStockLevel(99, true, 100)).toBe('LOW_STOCK');
      expect(resolveStockLevel(100, true, 100)).toBe('LOW_STOCK');
      expect(resolveStockLevel(101, true, 100)).toBe('IN_STOCK');
    });
  });
});

/**
 * The enums are hand-written here rather than imported from the Prisma client
 * so the domain stays database-free. These assertions are the tripwire for the
 * two copies drifting apart — the values are persisted, so reordering is fine
 * but renaming is a migration.
 */
describe('canonical enums', () => {
  it('keeps the documented members', () => {
    expect([...PRODUCT_STATUSES]).toEqual(['ACTIVE', 'DRAFT', 'ARCHIVED']);
    expect([...ORDER_STATUSES]).toEqual(['OPEN', 'CLOSED', 'CANCELLED']);
    expect(PAYMENT_STATUSES).toContain('UNKNOWN');
    expect(FULFILLMENT_STATUSES).toContain('UNKNOWN');
  });

  it('has no duplicate members', () => {
    for (const values of [
      PRODUCT_STATUSES,
      ORDER_STATUSES,
      PAYMENT_STATUSES,
      FULFILLMENT_STATUSES,
    ]) {
      expect(new Set(values).size).toBe(values.length);
    }
  });
});
