import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma, PlatformWriteResource } from '@prisma/client';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import type {
  EcommerceAdapter,
  ProductWritePatch,
  VariantWritePatch,
} from '../../integrations/ecommerce/ecommerce-adapter.interface';
import { PlatformWriteUnverifiedError } from '../../integrations/ecommerce/ecommerce-adapter.interface';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AdapterProvider } from '../sync/sync.service';

/**
 * Pushes an edit made in the dashboard back to the source platform.
 *
 * This exists because a local-only write is a lie: the operator changes a
 * price, sees it saved, and the next sync silently restores the platform's
 * value. So the platform is treated as the source of truth — callers push
 * FIRST and only write locally once the platform has accepted the change.
 *
 * It is deliberately platform-agnostic. It resolves an `EcommerceAdapter`
 * through `AdapterProvider` and never names a platform, so the catalog and
 * inventory modules can depend on it without breaking the core/integration
 * boundary.
 *
 * When the store has no live connection (the seeded demo store, or a store the
 * operator disconnected) every push is a no-op and the edit stays local. That
 * is what makes the demo usable before any real account is connected.
 *
 * Three things guard the only code path in this repository that can change
 * someone's live storefront:
 *
 * 1. A kill switch (`PLATFORM_WRITES_ENABLED`) that stops every outbound write
 *    without disconnecting the store and throwing the credentials away.
 * 2. A ceiling per store per minute. Nothing else bounds concurrency: a fresh
 *    client is built for every push, so its request spacing is per-instance and
 *    N concurrent edits mean N concurrent requests.
 * 3. A row in `platform_writes` for every attempt, written BEFORE the request
 *    leaves. It is the only thing that can answer "who changed this price, and
 *    what was it before".
 */
@Injectable()
export class PlatformWriter {
  private readonly logger = new Logger(PlatformWriter.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterProvider,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  /** True when the store has credentials we can actually write through. */
  async isConnected(storeId: string): Promise<boolean> {
    const connection = await this.prisma.storeConnection.findUnique({
      where: { storeId },
      select: { status: true },
    });
    return connection?.status === 'CONNECTED';
  }

  /**
   * The demonstration store never reaches a storefront, whatever its state.
   *
   * Training mode promises the operator that nothing they do is real. Today the
   * demo store also happens to have no connection, so a push would no-op on its
   * own — but that is an accident of setup, not a guarantee, and someone
   * connecting a platform to it (by hand, or by clicking connect while in
   * training) would silently turn a sandbox into a live storefront.
   */
  private async isDemoStore(storeId: string): Promise<boolean> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { isDemo: true },
    });
    return store?.isDemo === true;
  }

  async pushProduct(
    storeId: string,
    externalProductId: string,
    patch: ProductWritePatch,
    context: WriteContext = {},
  ): Promise<PushOutcome> {
    if (Object.keys(patch).length === 0) return VERIFIED;
    if (await this.isDemoStore(storeId)) return VERIFIED;
    if (!(await this.isConnected(storeId))) return VERIFIED;

    return this.send(
      { storeId, resource: 'PRODUCT', externalId: externalProductId, patch, context },
      async (adapter) => {
        if (!adapter.capabilities.writeProducts || !adapter.updateProduct) {
          throw new BadRequestException(
            'A plataforma conectada não permite editar produtos por aqui.',
          );
        }
        await adapter.updateProduct(externalProductId, patch);
      },
    );
  }

  async pushVariant(
    storeId: string,
    externalProductId: string,
    externalVariantId: string,
    patch: VariantWritePatch,
    context: WriteContext = {},
  ): Promise<PushOutcome> {
    // costPrice is ours: the operator enters it here to get margin, and it is
    // not something they asked us to overwrite on the platform. Everything
    // else in the patch is a real storefront value and does get pushed.
    const { costPrice: _costPrice, ...outbound } = patch;
    if (Object.keys(outbound).length === 0) return VERIFIED;
    if (await this.isDemoStore(storeId)) return VERIFIED;
    if (!(await this.isConnected(storeId))) return VERIFIED;

    return this.send(
      {
        storeId,
        resource: 'VARIANT',
        externalId: externalVariantId,
        patch: outbound,
        context,
      },
      async (adapter) => {
        if (!adapter.updateVariant) {
          throw new BadRequestException(
            'A plataforma conectada não permite editar variações por aqui.',
          );
        }

        const needsPrice =
          outbound.price !== undefined || outbound.compareAtPrice !== undefined;
        if (needsPrice && !adapter.capabilities.writeVariantPrice) {
          throw new BadRequestException(
            'A plataforma conectada não permite alterar preços por aqui.',
          );
        }
        if (outbound.stock !== undefined && !adapter.capabilities.writeVariantStock) {
          throw new BadRequestException(
            'A plataforma conectada não permite alterar o estoque por aqui.',
          );
        }

        await adapter.updateVariant(externalProductId, externalVariantId, outbound);
      },
    );
  }

  /**
   * The one place an outbound write is recorded, throttled and classified.
   *
   * The ledger row is created before `run` is called so that a process that
   * dies mid request still leaves a PENDING row behind — the only signal that
   * the platform may hold a value this dashboard never learned about.
   */
  private async send(
    attempt: {
      storeId: string;
      resource: PlatformWriteResource;
      externalId: string;
      patch: object;
      context: WriteContext;
    },
    run: (adapter: EcommerceAdapter) => Promise<void>,
  ): Promise<PushOutcome> {
    const { storeId, resource, externalId, patch, context } = attempt;

    // Counted before our own row exists, so the ceiling means "writes already
    // sent", not "writes including this one".
    const recentWrites = await this.prisma.platformWrite.count({
      where: { storeId, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });

    const record = await this.prisma.platformWrite.create({
      data: {
        storeId,
        userId: context.userId ?? null,
        resource,
        externalId,
        patch: patch as Prisma.InputJsonObject,
        previousValues: (context.previousValues ?? undefined) as
          | Prisma.InputJsonObject
          | undefined,
        status: 'PENDING',
      },
      select: { id: true },
    });

    const blocked = !this.env.PLATFORM_WRITES_ENABLED
      ? 'As alterações para a loja estão desativadas no momento. Nada foi enviado.'
      : recentWrites >= this.env.PLATFORM_WRITE_MAX_PER_MINUTE
        ? `Limite de ${this.env.PLATFORM_WRITE_MAX_PER_MINUTE} alterações por minuto atingido. Nada foi enviado — tente de novo em instantes.`
        : null;

    if (blocked) {
      await this.settle(record.id, 'BLOCKED', blocked);
      this.logger.warn(`Escrita bloqueada (${resource} ${externalId}): ${blocked}`);
      throw new ServiceUnavailableException(blocked);
    }

    try {
      await run(await this.adapters.getAdapter(storeId));
    } catch (error) {
      // The platform accepted the change and only the read-back failed. The
      // store HAS changed, so reporting a failure would make the operator
      // retry and change the storefront twice.
      if (error instanceof PlatformWriteUnverifiedError) {
        const warning =
          'A alteração foi aplicada na loja, mas não conseguimos confirmar o resultado. Sincronize para atualizar o painel.';
        await this.settle(record.id, 'UNVERIFIED', error.message);
        this.logger.warn(
          `Escrita aplicada mas não confirmada (${resource} ${externalId}): ${error.message}`,
        );
        return { verified: false, warning };
      }

      const detail = error instanceof Error ? error.message : String(error);
      await this.settle(record.id, 'REJECTED', detail);
      this.logger.error(
        `Falha ao enviar ${resource} ${externalId} para a plataforma: ${detail}`,
      );
      throw new BadGatewayException(
        `A loja recusou a alteração e nada foi salvo. Detalhe da plataforma: ${detail}`,
      );
    }

    await this.settle(record.id, 'APPLIED', null);
    return VERIFIED;
  }

  private async settle(
    id: string,
    status: 'APPLIED' | 'UNVERIFIED' | 'REJECTED' | 'BLOCKED',
    error: string | null,
  ): Promise<void> {
    await this.prisma.platformWrite.update({
      where: { id },
      data: { status, error, completedAt: new Date() },
    });
  }
}

/** What a push did, from the point of view of the screen that asked for it. */
export interface PushOutcome {
  /**
   * False when the store changed but we could not read back what it now holds.
   * The caller should still save locally; the dashboard and the store may
   * disagree until the next sync.
   */
  verified: boolean;
  /** Operator-facing note, present only when `verified` is false. */
  warning?: string;
}

/** Who asked for the write, and what the fields held before it. */
export interface WriteContext {
  userId?: string | null;
  previousValues?: Record<string, unknown> | null;
}

/** The session behind an edit, threaded down from the controller. */
export interface WriteActor {
  userId?: string | null;
}

const VERIFIED: PushOutcome = { verified: true };

/**
 * The values a patch is about to overwrite, ready to store as JSON.
 *
 * Money arrives from Prisma as a Decimal instance, which serialises to `{}` and
 * would leave the ledger unable to answer the one question it exists for — what
 * was the price before? Anything object-shaped is stringified for that reason.
 *
 * A field the caller did not select is skipped rather than recorded as null,
 * because "it was empty" and "we never looked" must not read the same.
 */
export function pickPrevious(
  row: Record<string, unknown>,
  fields: readonly string[],
): Record<string, unknown> {
  const previous: Record<string, unknown> = {};

  for (const field of fields) {
    if (!(field in row)) continue;
    const value = row[field];
    previous[field] =
      value !== null && typeof value === 'object' ? String(value) : value;
  }

  return previous;
}
