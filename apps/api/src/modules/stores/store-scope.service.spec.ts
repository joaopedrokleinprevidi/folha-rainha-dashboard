import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from './store-scope.service';

/**
 * Which store a request without an explicit storeId lands on.
 *
 * This is the moment a real store is connected for the first time. The seed
 * creates the demo store, so the demo row is always the OLDEST — and picking
 * the oldest would keep every screen answering with demo numbers after the
 * operator connects the store they actually sell from.
 */

interface StoreSeed {
  id: string;
  createdAt: Date;
  connected?: boolean;
}

function harness(seeds: StoreSeed[]) {
  const findFirst = jest.fn(
    async (args?: { where?: { connection?: { status?: string } } }) => {
      const wantsConnected = args?.where?.connection?.status === 'CONNECTED';
      const pool = wantsConnected ? seeds.filter((s) => s.connected) : seeds;
      const oldest = [...pool].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      )[0];
      return oldest ?? null;
    },
  );

  const prisma = {
    store: { findFirst, findUnique: jest.fn().mockResolvedValue(null) },
  } as unknown as PrismaService;

  return { service: new StoreScopeService(prisma), findFirst };
}

const DEMO: StoreSeed = { id: 'demo', createdAt: new Date('2026-01-01') };
const REAL: StoreSeed = {
  id: 'real',
  createdAt: new Date('2026-09-08'),
  connected: true,
};

describe('StoreScopeService.resolve without an explicit store', () => {
  it('picks the connected store over the older demo one', async () => {
    const { service } = harness([DEMO, REAL]);

    await expect(service.resolve()).resolves.toMatchObject({ id: 'real' });
  });

  it('falls back to the oldest store when none is connected', async () => {
    const { service } = harness([DEMO]);

    await expect(service.resolve()).resolves.toMatchObject({ id: 'demo' });
  });

  it('still refuses when there is no store at all', async () => {
    const { service } = harness([]);

    await expect(service.resolve()).rejects.toBeInstanceOf(NotFoundException);
  });

  it('never guesses when a storeId was given', async () => {
    const { service, findFirst } = harness([DEMO, REAL]);

    await expect(service.resolve('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });
});
