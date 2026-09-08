import { BadRequestException } from '@nestjs/common';
import type { Store } from '@prisma/client';
import { METRIC_DEFINITIONS } from '../../domain/ecommerce/metrics';
import type { DateRange } from '../../domain/ecommerce/types/pagination';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import type { StoreScopeService } from '../stores/store-scope.service';
import { AnalyticsService } from './analytics.service';
import {
  DEFAULT_TIMEZONE,
  buildBuckets,
  bucketsBefore,
  pickGranularity,
  rangeLengthInDays,
  resolveDateRange,
  resolveTimezone,
  type DateRangePreset,
} from './date-range';

/**
 * Analytics has two halves. The pure half — timezone-aware range resolution and
 * bucket generation — decides which day a sale belongs to and which days appear
 * on the chart; it is exercised directly here. The impure half is one thin
 * layer of aggregation on top, so it is exercised with Prisma mocked: no
 * database is touched anywhere in this file.
 */

const SP = 'America/Sao_Paulo'; // fixed at UTC-03:00 since Brazil dropped DST
const NY = 'America/New_York'; // still observes DST — the interesting case

/** 2026-09-07 12:30 in São Paulo. Every preset below is anchored to it. */
const NOW = new Date('2026-09-07T15:30:00.000Z');

const iso = (range: DateRange): [string, string] => [
  range.start.toISOString(),
  range.end.toISOString(),
];

// --- Timezone resolution ---------------------------------------------------

describe('resolveTimezone', () => {
  it('keeps a valid IANA zone', () => {
    expect(resolveTimezone(SP)).toBe(SP);
    expect(resolveTimezone(NY)).toBe(NY);
    expect(resolveTimezone('UTC')).toBe('UTC');
  });

  it('falls back to the store default rather than letting junk reach SQL', () => {
    // A bad value here would blow up inside `AT TIME ZONE` at query time.
    expect(resolveTimezone('Mars/Olympus_Mons')).toBe(DEFAULT_TIMEZONE);
    expect(resolveTimezone('')).toBe(DEFAULT_TIMEZONE);
    expect(resolveTimezone('   ')).toBe(DEFAULT_TIMEZONE);
    expect(resolveTimezone(null)).toBe(DEFAULT_TIMEZONE);
    expect(resolveTimezone(undefined)).toBe(DEFAULT_TIMEZONE);
  });

  it('defaults to São Paulo — this is a Brazilian store', () => {
    expect(DEFAULT_TIMEZONE).toBe('America/Sao_Paulo');
  });
});

// --- Presets ---------------------------------------------------------------

describe('resolveDateRange presets', () => {
  it.each<[DateRangePreset, string, string]>([
    ['today', '2026-09-07T03:00:00.000Z', '2026-09-08T03:00:00.000Z'],
    ['yesterday', '2026-09-06T03:00:00.000Z', '2026-09-07T03:00:00.000Z'],
    ['7d', '2026-09-01T03:00:00.000Z', '2026-09-08T03:00:00.000Z'],
    ['30d', '2026-08-09T03:00:00.000Z', '2026-09-08T03:00:00.000Z'],
    ['90d', '2026-06-10T03:00:00.000Z', '2026-09-08T03:00:00.000Z'],
    ['month', '2026-09-01T03:00:00.000Z', '2026-09-08T03:00:00.000Z'],
    ['last_month', '2026-08-01T03:00:00.000Z', '2026-09-01T03:00:00.000Z'],
    ['year', '2026-01-01T03:00:00.000Z', '2026-09-08T03:00:00.000Z'],
  ])('%s spans %s .. %s', (preset, start, end) => {
    expect(iso(resolveDateRange({ range: preset }, SP, NOW))).toEqual([start, end]);
  });

  it('defaults to the last 30 days when no preset is given', () => {
    expect(iso(resolveDateRange({}, SP, NOW))).toEqual(
      iso(resolveDateRange({ range: '30d' }, SP, NOW)),
    );
  });

  it('counts the rolling presets inclusively of today', () => {
    expect(rangeLengthInDays(resolveDateRange({ range: '7d' }, SP, NOW))).toBe(7);
    expect(rangeLengthInDays(resolveDateRange({ range: '30d' }, SP, NOW))).toBe(30);
    expect(rangeLengthInDays(resolveDateRange({ range: '90d' }, SP, NOW))).toBe(90);
  });

  it('is half-open, so yesterday and today tile without overlapping', () => {
    const yesterday = resolveDateRange({ range: 'yesterday' }, SP, NOW);
    const today = resolveDateRange({ range: 'today' }, SP, NOW);
    expect(yesterday.end.toISOString()).toBe(today.start.toISOString());
  });

  it('puts a late-evening São Paulo sale on the local day the owner made it', () => {
    // 23:30 on 2026-09-06 locally is already 2026-09-07 in UTC.
    const sale = new Date('2026-09-07T02:30:00.000Z');
    const yesterday = resolveDateRange({ range: 'yesterday' }, SP, NOW);
    const today = resolveDateRange({ range: 'today' }, SP, NOW);

    expect(sale >= yesterday.start && sale < yesterday.end).toBe(true);
    expect(sale >= today.start).toBe(false);
  });

  it('resolves last_month as the whole previous calendar month', () => {
    const range = resolveDateRange({ range: 'last_month' }, SP, NOW);
    expect(rangeLengthInDays(range)).toBe(31); // August
  });

  it('crosses a year boundary correctly', () => {
    const newYear = new Date('2026-01-02T15:00:00.000Z');
    expect(iso(resolveDateRange({ range: 'last_month' }, SP, newYear))).toEqual([
      '2025-12-01T03:00:00.000Z',
      '2026-01-01T03:00:00.000Z',
    ]);
    expect(iso(resolveDateRange({ range: 'year' }, SP, newYear))).toEqual([
      '2026-01-01T03:00:00.000Z',
      '2026-01-03T03:00:00.000Z',
    ]);
  });

  it('falls back to the default timezone when the store has a bad one', () => {
    expect(iso(resolveDateRange({ range: 'today' }, 'Nowhere/Nothing', NOW))).toEqual(
      iso(resolveDateRange({ range: 'today' }, SP, NOW)),
    );
  });
});

describe('resolveDateRange custom', () => {
  it('treats `to` as inclusive — the whole final day counts', () => {
    expect(
      iso(resolveDateRange({ range: 'custom', from: '2026-03-01', to: '2026-03-03' }, SP, NOW)),
    ).toEqual(['2026-03-01T03:00:00.000Z', '2026-03-04T03:00:00.000Z']);
  });

  it('gives a single day a full 24 hours', () => {
    const range = resolveDateRange(
      { range: 'custom', from: '2026-03-01', to: '2026-03-01' },
      SP,
      NOW,
    );
    expect(range.end.getTime() - range.start.getTime()).toBe(86_400_000);
  });

  it('swaps a reversed pair instead of returning an empty window', () => {
    expect(
      iso(resolveDateRange({ range: 'custom', from: '2026-03-03', to: '2026-03-01' }, SP, NOW)),
    ).toEqual(['2026-03-01T03:00:00.000Z', '2026-03-04T03:00:00.000Z']);
  });

  it('snaps a full ISO timestamp to the local calendar day it falls on', () => {
    // 22:00Z is 19:00 in São Paulo on the 1st; 02:00Z is 23:00 on the 2nd.
    expect(
      iso(
        resolveDateRange(
          { range: 'custom', from: '2026-03-01T22:00:00Z', to: '2026-03-03T02:00:00Z' },
          SP,
          NOW,
        ),
      ),
    ).toEqual(['2026-03-01T03:00:00.000Z', '2026-03-03T03:00:00.000Z']);
  });

  it('rejects a custom range that is missing an end', () => {
    expect(() => resolveDateRange({ range: 'custom', from: '2026-03-01' }, SP, NOW)).toThrow(
      BadRequestException,
    );
    expect(() => resolveDateRange({ range: 'custom', to: '2026-03-01' }, SP, NOW)).toThrow(
      BadRequestException,
    );
  });

  it('rejects an unparseable date with a Portuguese message', () => {
    expect(() =>
      resolveDateRange({ range: 'custom', from: 'ontem', to: '2026-03-01' }, SP, NOW),
    ).toThrow(/Data inválida em "from"/);
  });
});

describe('resolveDateRange across a DST transition', () => {
  // 2026-03-08 is the US spring-forward day: local midnight to local midnight
  // is 23 hours, not 24. Hard-coding 24h would shift every bucket after it.
  it('makes the spring-forward day 23 hours long', () => {
    const range = resolveDateRange(
      { range: 'custom', from: '2026-03-08', to: '2026-03-08' },
      NY,
      NOW,
    );
    expect(iso(range)).toEqual([
      '2026-03-08T05:00:00.000Z',
      '2026-03-09T04:00:00.000Z',
    ]);
    expect(range.end.getTime() - range.start.getTime()).toBe(23 * 3_600_000);
  });

  it('keeps São Paulo at a flat 24 hours all year', () => {
    for (const day of ['2026-02-15', '2026-06-15', '2026-10-18', '2026-11-01']) {
      const range = resolveDateRange({ range: 'custom', from: day, to: day }, SP, NOW);
      expect(range.end.getTime() - range.start.getTime()).toBe(86_400_000);
    }
  });
});

// --- Granularity -----------------------------------------------------------

describe('pickGranularity', () => {
  const days = (from: string, to: string): DateRange =>
    resolveDateRange({ range: 'custom', from, to }, SP, NOW);

  it('uses days for a month or less', () => {
    expect(pickGranularity(days('2026-01-01', '2026-01-01'))).toBe('day');
    expect(pickGranularity(days('2026-01-01', '2026-01-31'))).toBe('day'); // 31
  });

  it('switches to weeks past a month', () => {
    expect(pickGranularity(days('2026-01-01', '2026-02-01'))).toBe('week'); // 32
    expect(pickGranularity(days('2026-01-01', '2026-04-30'))).toBe('week'); // 120
  });

  it('switches to months past four', () => {
    expect(pickGranularity(days('2026-01-01', '2026-05-01'))).toBe('month'); // 121
    expect(pickGranularity(resolveDateRange({ range: 'year' }, SP, NOW))).toBe('month');
  });

  it('picks days for every rolling preset up to 30', () => {
    for (const range of ['today', 'yesterday', '7d', '30d'] as const) {
      expect(pickGranularity(resolveDateRange({ range }, SP, NOW))).toBe('day');
    }
    expect(pickGranularity(resolveDateRange({ range: '90d' }, SP, NOW))).toBe('week');
  });
});

// --- Buckets ---------------------------------------------------------------

describe('buildBuckets', () => {
  it('emits one bucket per local day, in order, with no gaps', () => {
    const range = resolveDateRange({ range: '7d' }, SP, NOW);
    const buckets = buildBuckets(range, 'day', SP);

    expect(buckets.map((bucket) => bucket.key)).toEqual([
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-05',
      '2026-09-06',
      '2026-09-07',
    ]);

    expect(buckets[0].start.toISOString()).toBe(range.start.toISOString());
    expect(buckets[buckets.length - 1].end.toISOString()).toBe(range.end.toISOString());

    for (let index = 1; index < buckets.length; index += 1) {
      expect(buckets[index].start.toISOString()).toBe(buckets[index - 1].end.toISOString());
    }
  });

  it('includes days that will have no sales — a chart with holes is a bug', () => {
    const range = resolveDateRange({ range: '30d' }, SP, NOW);
    expect(buildBuckets(range, 'day', SP)).toHaveLength(30);
  });

  it('truncates the first week bucket back to Monday, matching date_trunc', () => {
    // 2026-06-10 is a Wednesday; its week starts on Monday the 8th.
    const range = resolveDateRange(
      { range: 'custom', from: '2026-06-10', to: '2026-06-30' },
      SP,
      NOW,
    );
    expect(buildBuckets(range, 'week', SP).map((bucket) => bucket.key)).toEqual([
      '2026-06-08',
      '2026-06-15',
      '2026-06-22',
      '2026-06-29',
    ]);
  });

  it('emits calendar months, first-of-month keyed', () => {
    const range = resolveDateRange({ range: 'year' }, SP, NOW);
    const buckets = buildBuckets(range, 'month', SP);

    expect(buckets).toHaveLength(9);
    expect(buckets[0].key).toBe('2026-01-01');
    expect(buckets[8].key).toBe('2026-09-01');
    expect(buckets[1].start.toISOString()).toBe('2026-02-01T03:00:00.000Z');
  });

  it('keeps day buckets glued together across a DST transition', () => {
    const range = resolveDateRange(
      { range: 'custom', from: '2026-03-07', to: '2026-03-09' },
      NY,
      NOW,
    );
    const buckets = buildBuckets(range, 'day', NY);
    const hours = buckets.map(
      (bucket) => (bucket.end.getTime() - bucket.start.getTime()) / 3_600_000,
    );

    expect(buckets.map((bucket) => bucket.key)).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
    ]);
    expect(hours).toEqual([24, 23, 24]);
    expect(buckets[1].start.toISOString()).toBe(buckets[0].end.toISOString());
    expect(buckets[2].start.toISOString()).toBe(buckets[1].end.toISOString());
  });

  it('falls back to the default timezone for a junk zone', () => {
    const range = resolveDateRange({ range: '7d' }, SP, NOW);
    expect(buildBuckets(range, 'day', 'Nowhere/Nothing')).toEqual(
      buildBuckets(range, 'day', SP),
    );
  });
});

describe('bucketsBefore', () => {
  it('returns exactly `count` buckets ending where the current series starts', () => {
    const range = resolveDateRange({ range: '7d' }, SP, NOW);
    const current = buildBuckets(range, 'day', SP);
    const previous = bucketsBefore(current[0], current.length, 'day', SP);

    expect(previous).toHaveLength(7);
    expect(previous.map((bucket) => bucket.key)).toEqual([
      '2026-08-25',
      '2026-08-26',
      '2026-08-27',
      '2026-08-28',
      '2026-08-29',
      '2026-08-30',
      '2026-08-31',
    ]);
    expect(previous[6].end.toISOString()).toBe(current[0].start.toISOString());
  });

  it('shifts by whole months, not by a fixed number of milliseconds', () => {
    // This is what keeps the two chart lines index-aligned: February must line
    // up with February, not with "31 days before March".
    const range = resolveDateRange({ range: 'year' }, SP, NOW);
    const current = buildBuckets(range, 'month', SP);
    const previous = bucketsBefore(current[0], 3, 'month', SP);

    expect(previous.map((bucket) => bucket.key)).toEqual([
      '2025-10-01',
      '2025-11-01',
      '2025-12-01',
    ]);
    expect(previous[2].end.toISOString()).toBe(current[0].start.toISOString());
  });

  it('is contiguous', () => {
    const range = resolveDateRange({ range: '90d' }, SP, NOW);
    const current = buildBuckets(range, 'week', SP);
    const previous = bucketsBefore(current[0], current.length, 'week', SP);

    for (let index = 1; index < previous.length; index += 1) {
      expect(previous[index].start.toISOString()).toBe(
        previous[index - 1].end.toISOString(),
      );
    }
  });
});

// --- The service, with Prisma mocked ---------------------------------------

interface PrismaMock {
  $queryRaw: jest.Mock;
  order: { aggregate: jest.Mock };
  orderItem: { aggregate: jest.Mock };
  product: { findMany: jest.Mock };
}

describe('AnalyticsService', () => {
  let prisma: PrismaMock;
  let resolveStore: jest.Mock;
  let service: AnalyticsService;

  /** A deterministic window, so nothing here depends on the wall clock. */
  const WEEK = { range: 'custom', from: '2026-03-01', to: '2026-03-07' } as const;

  beforeEach(() => {
    prisma = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: { aggregate: jest.fn() },
      orderItem: { aggregate: jest.fn() },
      product: { findMany: jest.fn().mockResolvedValue([]) },
    };
    resolveStore = jest
      .fn()
      .mockResolvedValue({ id: 'store_1', timezone: SP } as unknown as Store);

    service = new AnalyticsService(
      prisma as unknown as PrismaService,
      { resolve: resolveStore } as unknown as StoreScopeService,
    );
  });

  describe('overview', () => {
    beforeEach(() => {
      prisma.order.aggregate
        .mockResolvedValueOnce({ _sum: { total: 12000 }, _count: { _all: 40 } })
        .mockResolvedValueOnce({ _sum: { total: 8000 }, _count: { _all: 32 } });
      prisma.orderItem.aggregate
        .mockResolvedValueOnce({ _sum: { quantity: 95 } })
        .mockResolvedValueOnce({ _sum: { quantity: 70 } });
    });

    it('compares the window against the one immediately before it', async () => {
      const overview = await service.overview({ ...WEEK });

      expect(overview.range).toEqual({
        start: '2026-03-01T03:00:00.000Z',
        end: '2026-03-08T03:00:00.000Z',
      });
      expect(overview.previousRange).toEqual({
        start: '2026-02-22T03:00:00.000Z',
        end: '2026-03-01T03:00:00.000Z',
      });
      expect(overview.previousRange.end).toBe(overview.range.start);
    });

    it('computes every headline metric and its change', async () => {
      const overview = await service.overview({ ...WEEK });

      expect(overview.revenue).toEqual({ value: 12000, previous: 8000, changePercent: 50 });
      expect(overview.orders).toEqual({ value: 40, previous: 32, changePercent: 25 });
      expect(overview.averageOrderValue).toEqual({
        value: 300,
        previous: 250,
        changePercent: 20,
      });
      expect(overview.unitsSold.value).toBe(95);
      expect(overview.unitsSold.changePercent).toBeCloseTo(35.714, 3);
    });

    it('publishes the domain metric definitions verbatim', async () => {
      const overview = await service.overview({ ...WEEK });
      expect(overview.definitions).toEqual({ ...METRIC_DEFINITIONS });
    });

    it('scopes and filters exactly the way isRevenueOrder does', async () => {
      await service.overview({ ...WEEK, storeId: 'store_1' });

      const where = prisma.order.aggregate.mock.calls[0][0].where;
      expect(where.storeId).toBe('store_1');
      expect(where.status.in.sort()).toEqual(['CLOSED', 'OPEN']);
      expect(where.paymentStatus.in.sort()).toEqual(['PAID', 'PARTIALLY_PAID']);
      expect(where.placedAt).toEqual({
        gte: new Date('2026-03-01T03:00:00.000Z'),
        lt: new Date('2026-03-08T03:00:00.000Z'),
      });
      // Units are counted over the same order filter, never a looser one.
      expect(prisma.orderItem.aggregate.mock.calls[0][0].where.order).toEqual(where);
    });

    it('never divides by zero on an empty store', async () => {
      prisma.order.aggregate.mockReset();
      prisma.orderItem.aggregate.mockReset();
      prisma.order.aggregate.mockResolvedValue({
        _sum: { total: null },
        _count: { _all: 0 },
      });
      prisma.orderItem.aggregate.mockResolvedValue({ _sum: { quantity: null } });

      const overview = await service.overview({ ...WEEK });

      expect(overview.revenue).toEqual({ value: 0, previous: 0, changePercent: 0 });
      expect(overview.averageOrderValue.value).toBe(0);
      expect(overview.unitsSold.value).toBe(0);
    });

    it('reports a change of null when there is no baseline', async () => {
      prisma.order.aggregate.mockReset();
      prisma.orderItem.aggregate.mockReset();
      prisma.order.aggregate
        .mockResolvedValueOnce({ _sum: { total: 500 }, _count: { _all: 2 } })
        .mockResolvedValueOnce({ _sum: { total: 0 }, _count: { _all: 0 } });
      prisma.orderItem.aggregate.mockResolvedValue({ _sum: { quantity: 3 } });

      const overview = await service.overview({ ...WEEK });
      expect(overview.revenue.changePercent).toBeNull();
    });

    it('rounds money to the cent', async () => {
      prisma.order.aggregate.mockReset();
      prisma.orderItem.aggregate.mockReset();
      prisma.order.aggregate.mockResolvedValue({
        _sum: { total: 1000.005999 },
        _count: { _all: 3 },
      });
      prisma.orderItem.aggregate.mockResolvedValue({ _sum: { quantity: 1 } });

      const overview = await service.overview({ ...WEEK });
      expect(overview.revenue.value).toBe(1000.01);
      expect(overview.averageOrderValue.value).toBe(333.34);
    });
  });

  describe('revenueSeries', () => {
    it('fills every bucket in the window, including the days with no sales', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ bucket: '2026-03-03', revenue: 1250.5, orders: 4 }])
        .mockResolvedValueOnce([]);

      const series = await service.revenueSeries({ ...WEEK });

      expect(series.granularity).toBe('day');
      expect(series.points).toEqual([
        { date: '2026-03-01T03:00:00.000Z', revenue: 0, orders: 0 },
        { date: '2026-03-02T03:00:00.000Z', revenue: 0, orders: 0 },
        { date: '2026-03-03T03:00:00.000Z', revenue: 1250.5, orders: 4 },
        { date: '2026-03-04T03:00:00.000Z', revenue: 0, orders: 0 },
        { date: '2026-03-05T03:00:00.000Z', revenue: 0, orders: 0 },
        { date: '2026-03-06T03:00:00.000Z', revenue: 0, orders: 0 },
        { date: '2026-03-07T03:00:00.000Z', revenue: 0, orders: 0 },
      ]);
    });

    it('returns a comparison series of exactly the same length, index-aligned', async () => {
      const series = await service.revenueSeries({ ...WEEK });

      expect(series.previousPoints).toHaveLength(series.points.length);
      expect(series.previousPoints[0].date).toBe('2026-02-22T03:00:00.000Z');
      expect(series.previousPoints[6].date).toBe('2026-02-28T03:00:00.000Z');
    });

    it('emits a full ISO instant, not a bare date, so the browser renders the right day', async () => {
      const series = await service.revenueSeries({ ...WEEK });
      for (const point of series.points) {
        expect(point.date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      }
    });

    it('honours an explicit granularity', async () => {
      const series = await service.revenueSeries({ ...WEEK, granularity: 'month' });
      expect(series.granularity).toBe('month');
      expect(series.points).toHaveLength(1);
      expect(series.points[0].date).toBe('2026-03-01T03:00:00.000Z');
    });

    it('coarsens rather than truncating when a granularity would blow past the point cap', async () => {
      const series = await service.revenueSeries({
        range: 'custom',
        from: '2020-01-01',
        to: '2026-01-01',
        granularity: 'day',
      });

      expect(series.granularity).toBe('month');
      expect(series.points.length).toBeLessThanOrEqual(400);
      expect(series.points[0].date).toBe('2020-01-01T03:00:00.000Z');
      // Coarsened, never cut short: the last month of the window is still there.
      expect(series.points[series.points.length - 1].date).toBe(
        '2026-01-01T03:00:00.000Z',
      );
    });

    it('asks the database once per series and nothing more', async () => {
      await service.revenueSeries({ ...WEEK });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });
  });

  describe('topProducts', () => {
    it('prefers the live catalog name and falls back to the historical one', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          productId: 'prod_1',
          itemName: 'Camiseta Iemanjá (nome antigo)',
          itemSku: 'SKU-ANTIGO',
          itemImageUrl: null,
          unitsSold: 12,
          revenue: 958.8,
        },
        {
          productId: null,
          itemName: 'Caneca Ogum',
          itemSku: 'CAN-OGUM-UN',
          itemImageUrl: 'https://cdn.example/caneca.jpg',
          unitsSold: 3,
          revenue: 299.70000000000005,
        },
      ]);
      prisma.product.findMany.mockResolvedValueOnce([
        {
          id: 'prod_1',
          name: 'Camiseta Iemanjá',
          imageUrl: 'https://cdn.example/img-a.jpg',
          variants: [{ sku: 'CAM-IEMANJA-M' }],
        },
      ]);

      const top = await service.topProducts({ ...WEEK, limit: 8 });

      expect(top[0]).toEqual({
        productId: 'prod_1',
        name: 'Camiseta Iemanjá',
        imageUrl: 'https://cdn.example/img-a.jpg',
        sku: 'CAM-IEMANJA-M',
        unitsSold: 12,
        revenue: 958.8,
      });
      // A deleted product keeps the name the sale was made under.
      expect(top[1]).toEqual({
        productId: null,
        name: 'Caneca Ogum',
        imageUrl: 'https://cdn.example/caneca.jpg',
        sku: 'CAN-OGUM-UN',
        unitsSold: 3,
        revenue: 299.7,
      });
    });

    it('only looks up the products that still exist', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        { productId: null, itemName: 'Órfão', itemSku: null, itemImageUrl: null, unitsSold: 1, revenue: 10 },
      ]);

      await service.topProducts({ ...WEEK, limit: 8 });
      expect(prisma.product.findMany).not.toHaveBeenCalled();
    });
  });

  describe('customerAnalytics', () => {
    it('measures new and returning customers against the previous window', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ count: 12 }]) // new, current
        .mockResolvedValueOnce([{ count: 8 }]) // new, previous
        .mockResolvedValueOnce([{ count: 30 }]) // returning, current
        .mockResolvedValueOnce([{ count: 25 }]) // returning, previous
        .mockResolvedValueOnce([
          { id: 'cus_1', name: 'Maria Oliveira', ordersCount: 4, totalSpent: 1250.4999999 },
        ]);

      const analytics = await service.customerAnalytics({ ...WEEK });

      expect(analytics.newCustomers).toEqual({
        value: 12,
        previous: 8,
        changePercent: 50,
      });
      expect(analytics.returningCustomers).toEqual({
        value: 30,
        previous: 25,
        changePercent: 20,
      });
      expect(analytics.topCustomers).toEqual([
        { id: 'cus_1', name: 'Maria Oliveira', ordersCount: 4, totalSpent: 1250.5 },
      ]);
    });

    it('reports zero rather than undefined when the query comes back empty', async () => {
      const analytics = await service.customerAnalytics({ ...WEEK });
      expect(analytics.newCustomers.value).toBe(0);
      expect(analytics.returningCustomers.value).toBe(0);
      expect(analytics.topCustomers).toEqual([]);
    });
  });

  it('resolves the store through StoreScopeService on every route', async () => {
    prisma.order.aggregate.mockResolvedValue({
      _sum: { total: 0 },
      _count: { _all: 0 },
    });
    prisma.orderItem.aggregate.mockResolvedValue({ _sum: { quantity: 0 } });

    await service.overview({ ...WEEK });
    await service.revenueSeries({ ...WEEK });
    await service.topProducts({ ...WEEK, limit: 8 });
    await service.customerAnalytics({ ...WEEK });

    expect(resolveStore).toHaveBeenCalledTimes(4);
  });
});
