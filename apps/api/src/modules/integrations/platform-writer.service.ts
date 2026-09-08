import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type {
  ProductWritePatch,
  VariantWritePatch,
} from '../../integrations/ecommerce/ecommerce-adapter.interface';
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
 */
@Injectable()
export class PlatformWriter {
  private readonly logger = new Logger(PlatformWriter.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterProvider,
  ) {}

  /** True when the store has credentials we can actually write through. */
  async isConnected(storeId: string): Promise<boolean> {
    const connection = await this.prisma.storeConnection.findUnique({
      where: { storeId },
      select: { status: true },
    });
    return connection?.status === 'CONNECTED';
  }

  async pushProduct(
    storeId: string,
    externalProductId: string,
    patch: ProductWritePatch,
  ): Promise<void> {
    if (Object.keys(patch).length === 0) return;
    if (!(await this.isConnected(storeId))) return;

    const adapter = await this.adapters.getAdapter(storeId);
    if (!adapter.capabilities.writeProducts || !adapter.updateProduct) {
      throw new BadRequestException(
        'A plataforma conectada não permite editar produtos por aqui.',
      );
    }

    try {
      await adapter.updateProduct(externalProductId, patch);
    } catch (error) {
      this.fail('produto', externalProductId, error);
    }
  }

  async pushVariant(
    storeId: string,
    externalProductId: string,
    externalVariantId: string,
    patch: VariantWritePatch,
  ): Promise<void> {
    // costPrice is ours: the operator enters it here to get margin, and it is
    // not something they asked us to overwrite on the platform. Everything
    // else in the patch is a real storefront value and does get pushed.
    const { costPrice: _costPrice, ...outbound } = patch;
    if (Object.keys(outbound).length === 0) return;
    if (!(await this.isConnected(storeId))) return;

    const adapter = await this.adapters.getAdapter(storeId);
    if (!adapter.updateVariant) {
      throw new BadRequestException(
        'A plataforma conectada não permite editar variações por aqui.',
      );
    }

    const needsPrice = outbound.price !== undefined || outbound.compareAtPrice !== undefined;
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

    try {
      await adapter.updateVariant(externalProductId, externalVariantId, outbound);
    } catch (error) {
      this.fail('variação', externalVariantId, error);
    }
  }

  /**
   * Turns an adapter failure into a 502 the operator can act on. Throwing here
   * is the point: the caller has not written anything locally yet, so the
   * dashboard and the store cannot drift apart.
   */
  private fail(resource: string, externalId: string, error: unknown): never {
    const detail = error instanceof Error ? error.message : String(error);
    this.logger.error(
      `Falha ao enviar ${resource} ${externalId} para a plataforma: ${detail}`,
    );
    throw new BadGatewayException(
      `A loja recusou a alteração e nada foi salvo. Detalhe da plataforma: ${detail}`,
    );
  }
}
