import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import type { AppEnv } from '../../infrastructure/config/env';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  PlatformWriteUnverifiedError,
  type EcommerceAdapter,
} from '../../integrations/ecommerce/ecommerce-adapter.interface';
import type { AdapterProvider } from '../sync/sync.service';
import { PlatformWriter, pickPrevious } from './platform-writer.service';

/**
 * The gate between an operator's edit and someone's live storefront.
 *
 * These tests care about three things, in this order: nothing leaves that the
 * operator did not ask to send, nothing leaves when writes are switched off or
 * running away, and every attempt leaves a trace that survives the request.
 */

interface WriteRow {
  id: string;
  data: Record<string, unknown>;
  updates: Array<Record<string, unknown>>;
}

function harness(options: {
  connected?: boolean;
  isDemo?: boolean;
  writesEnabled?: boolean;
  maxPerMinute?: number;
  writesLastMinute?: number;
  adapter?: Partial<EcommerceAdapter>;
}) {
  const rows: WriteRow[] = [];
  const sent: Array<{ method: string; args: unknown[] }> = [];

  const adapter = {
    capabilities: {
      writeProducts: true,
      writeVariantPrice: true,
      writeVariantStock: true,
    },
    async updateProduct(...args: unknown[]) {
      sent.push({ method: 'updateProduct', args });
      return {} as never;
    },
    async updateVariant(...args: unknown[]) {
      sent.push({ method: 'updateVariant', args });
      return {} as never;
    },
    ...options.adapter,
  } as unknown as EcommerceAdapter;

  const prisma = {
    store: {
      async findUnique() {
        return { id: 'store', isDemo: options.isDemo === true };
      },
    },
    storeConnection: {
      async findUnique() {
        return options.connected === false ? null : { status: 'CONNECTED' };
      },
    },
    platformWrite: {
      async count() {
        return options.writesLastMinute ?? 0;
      },
      async create({ data }: { data: Record<string, unknown> }) {
        const row: WriteRow = { id: `w${rows.length}`, data, updates: [] };
        rows.push(row);
        return { id: row.id };
      },
      async update({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) {
        rows.find((row) => row.id === where.id)?.updates.push(data);
        return {};
      },
    },
  } as unknown as PrismaService;

  const adapters = {
    async getAdapter() {
      return adapter;
    },
  } as unknown as AdapterProvider;

  const env = {
    PLATFORM_WRITES_ENABLED: options.writesEnabled ?? true,
    PLATFORM_WRITE_MAX_PER_MINUTE: options.maxPerMinute ?? 60,
  } as AppEnv;

  return { writer: new PlatformWriter(prisma, adapters, env), rows, sent };
}

/** The final status a row settled on, which is what the ledger is read for. */
const finalStatus = (row: WriteRow): unknown =>
  row.updates.at(-1)?.status ?? row.data.status;

describe('pickPrevious', () => {
  it('keeps only the fields the patch is about to overwrite', () => {
    const row = { price: 129.9, stock: 5, sku: 'CAM-P-VD', name: 'Camiseta' };

    expect(pickPrevious(row, ['price', 'stock'])).toEqual({
      price: 129.9,
      stock: 5,
    });
  });

  it('keeps an explicit null, because "it was empty" is an answer', () => {
    expect(pickPrevious({ sku: null }, ['sku'])).toEqual({ sku: null });
  });

  it('skips a field the row never selected, rather than inventing a null', () => {
    expect(pickPrevious({ price: 10 }, ['price', 'stock'])).toEqual({ price: 10 });
  });

  /**
   * Prisma hands money over as a Decimal object. Left alone it lands in the
   * JSON column as {} — a ledger row that cannot answer what the price was.
   */
  it('stringifies a Decimal so the ledger stays readable', () => {
    const decimal = { toFixed: () => '129.90', toString: () => '129.90' };

    expect(pickPrevious({ price: decimal }, ['price'])).toEqual({
      price: '129.90',
    });
  });
});

describe('PlatformWriter — what never leaves', () => {
  it('strips costPrice, which is ours and was never asked to be published', async () => {
    const { writer, sent } = harness({});

    await writer.pushVariant('store', '42', '7', { costPrice: 18, stock: 3 });

    expect(sent[0].args[2]).toEqual({ stock: 3 });
  });

  it('sends nothing at all when the patch is only costPrice', async () => {
    const { writer, sent } = harness({});

    await writer.pushVariant('store', '42', '7', { costPrice: 18 });

    expect(sent).toHaveLength(0);
  });

  it('stays local when the store has no live connection', async () => {
    const { writer, sent } = harness({ connected: false });

    const outcome = await writer.pushVariant('store', '42', '7', { stock: 3 });

    expect(sent).toHaveLength(0);
    expect(outcome.verified).toBe(true);
  });
});

describe('PlatformWriter — the demonstration store', () => {
  /**
   * Training mode promises that nothing the operator does is real. Today the
   * demo store also has no connection, so a push would no-op anyway — but that
   * is an accident of setup, not a guarantee. Someone connecting a platform to
   * the demo store, by hand or by accident, must not turn a sandbox into a live
   * storefront.
   */
  it('refuses to send anything, even with a live connection', async () => {
    const { writer, sent } = harness({ connected: true, isDemo: true });

    const outcome = await writer.pushVariant('store', '42', '7', { price: 129.9 });

    expect(sent).toHaveLength(0);
    expect(outcome.verified).toBe(true);
  });

  it('leaves no ledger row, because nothing was ever attempted', async () => {
    const { writer, rows } = harness({ connected: true, isDemo: true });

    await writer.pushProduct('store', '42', { name: 'Camiseta' });

    expect(rows).toHaveLength(0);
  });
});

describe('PlatformWriter — the brakes', () => {
  it('refuses to send anything while writes are switched off', async () => {
    const { writer, sent, rows } = harness({ writesEnabled: false });

    await expect(
      writer.pushVariant('store', '42', '7', { price: 129.9 }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(sent).toHaveLength(0);
    expect(finalStatus(rows[0])).toBe('BLOCKED');
  });

  it('refuses once the store hit its writes-per-minute ceiling', async () => {
    const { writer, sent, rows } = harness({
      maxPerMinute: 10,
      writesLastMinute: 10,
    });

    await expect(
      writer.pushVariant('store', '42', '7', { price: 129.9 }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(sent).toHaveLength(0);
    expect(finalStatus(rows[0])).toBe('BLOCKED');
  });

  it('still sends while below the ceiling', async () => {
    const { writer, sent } = harness({ maxPerMinute: 10, writesLastMinute: 9 });

    await writer.pushVariant('store', '42', '7', { price: 129.9 });

    expect(sent).toHaveLength(1);
  });
});

describe('PlatformWriter — the outbound ledger', () => {
  it('records the attempt BEFORE it leaves, so a crash still leaves a trace', async () => {
    const { writer, rows } = harness({
      adapter: {
        async updateVariant() {
          // Whatever the platform does, the row already exists by now.
          expect(rows).toHaveLength(1);
          expect(rows[0].data.status).toBe('PENDING');
          return {} as never;
        },
      },
    });

    await writer.pushVariant('store', '42', '7', { price: 129.9 });

    expect(finalStatus(rows[0])).toBe('APPLIED');
  });

  it('keeps who did it, what was sent and what it was before', async () => {
    const { writer, rows } = harness({});

    await writer.pushVariant(
      'store',
      '42',
      '7',
      { price: 129.9 },
      { userId: 'user-1', previousValues: { price: 89.9 } },
    );

    expect(rows[0].data).toMatchObject({
      storeId: 'store',
      userId: 'user-1',
      resource: 'VARIANT',
      externalId: '7',
      patch: { price: 129.9 },
      previousValues: { price: 89.9 },
    });
  });

  it('marks the row REJECTED and fails loudly when the platform refuses', async () => {
    const { writer, rows } = harness({
      adapter: {
        async updateVariant() {
          throw new Error('422 Unprocessable Entity');
        },
      },
    });

    await expect(
      writer.pushVariant('store', '42', '7', { price: 129.9 }),
    ).rejects.toBeInstanceOf(BadGatewayException);

    expect(finalStatus(rows[0])).toBe('REJECTED');
  });
});

describe('PlatformWriter — the write that landed but could not be read back', () => {
  /**
   * The store HAS changed. Throwing here would tell the operator "nothing was
   * saved", they would retry, and the storefront would take the change twice.
   */
  it('does not throw, and reports the write as unverified', async () => {
    const { writer } = harness({
      adapter: {
        async updateVariant() {
          throw new PlatformWriteUnverifiedError('não conseguimos reler');
        },
      },
    });

    const outcome = await writer.pushVariant('store', '42', '7', { price: 129.9 });

    expect(outcome.verified).toBe(false);
    expect(outcome.warning).toMatch(/aplicada na loja/i);
  });

  it('marks the row UNVERIFIED, which is the row worth auditing later', async () => {
    const { writer, rows } = harness({
      adapter: {
        async updateVariant() {
          throw new PlatformWriteUnverifiedError('não conseguimos reler');
        },
      },
    });

    await writer.pushVariant('store', '42', '7', { price: 129.9 });

    expect(finalStatus(rows[0])).toBe('UNVERIFIED');
  });
});
