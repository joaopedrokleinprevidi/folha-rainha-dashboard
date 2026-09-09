import { BadRequestException, NotFoundException } from '@nestjs/common';
import { runInRequestContext } from '../../infrastructure/context/request-context';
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
  isDemo?: boolean;
}

function harness(seeds: StoreSeed[]) {
  const findFirst = jest.fn(
    async (args?: {
      where?: { connection?: { status?: string }; isDemo?: boolean };
    }) => {
      const wantsConnected = args?.where?.connection?.status === 'CONNECTED';
      const wantsDemo = args?.where?.isDemo === true;
      const pool = wantsConnected
        ? seeds.filter((s) => s.connected)
        : wantsDemo
          ? seeds.filter((s) => s.isDemo)
          : seeds;
      const oldest = [...pool].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      )[0];
      return oldest ?? null;
    },
  );

  const prisma = {
    store: {
      findFirst,
      findUnique: jest.fn(async (args: { where: { id: string } }) => {
        return seeds.find((seed) => seed.id === args.where.id) ?? null;
      }),
    },
  } as unknown as PrismaService;

  return { service: new StoreScopeService(prisma), findFirst };
}

/** Runs `fn` as if the request carried the training header. */
function inTraining<T>(fn: () => Promise<T>): Promise<T> {
  return runInRequestContext({ training: true }, fn);
}

const DEMO: StoreSeed = { id: 'demo', createdAt: new Date('2026-01-01'), isDemo: true };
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

/**
 * Training mode.
 *
 * The promise the screen makes is absolute — "mexa em tudo, nada disso é real" —
 * so it cannot depend on the demo store merely happening to have no connection.
 * Every request in training resolves to the demonstration store, and a request
 * that names a different one is refused rather than quietly redirected: a silent
 * redirect would let an operator believe they edited the store they typed.
 */
describe('StoreScopeService.resolve in training mode', () => {
  it('answers from the demonstration store, not the connected one', async () => {
    const { service } = harness([DEMO, REAL]);

    await expect(inTraining(() => service.resolve())).resolves.toMatchObject({
      id: 'demo',
    });
  });

  it('accepts the demonstration store by id', async () => {
    const { service } = harness([DEMO, REAL]);

    await expect(inTraining(() => service.resolve('demo'))).resolves.toMatchObject({
      id: 'demo',
    });
  });

  it('refuses a request that names the real store', async () => {
    const { service } = harness([DEMO, REAL]);

    await expect(inTraining(() => service.resolve('real'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses outright when there is no demonstration store to play in', async () => {
    const { service } = harness([REAL]);

    await expect(inTraining(() => service.resolve())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('leaves a normal request completely alone', async () => {
    const { service } = harness([DEMO, REAL]);

    await expect(service.resolve()).resolves.toMatchObject({ id: 'real' });
  });
});
