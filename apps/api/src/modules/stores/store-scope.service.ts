import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Store } from '@prisma/client';
import { isTrainingRequest } from '../../infrastructure/context/request-context';
import { PrismaService } from '../../infrastructure/database/prisma.service';

/**
 * Resolves which store a request operates on.
 *
 * This deployment is single-tenant, so "the store" is usually the only one in
 * the database. Routing every query through here anyway means two things:
 * no service ever trusts a storeId straight off the wire, and turning this
 * into a multi-tenant lookup later is a change to one file.
 */
@Injectable()
export class StoreScopeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * @param storeId Optional, and always validated when present. When omitted, a
   *   store with a LIVE CONNECTION wins; only if none is connected does the
   *   oldest one answer.
   *
   * The order matters the first time a real store is connected. The seed creates
   * the demo store, so the demo row is always the oldest — resolving by age
   * would keep every screen answering with demo numbers after the operator
   * connected the store they actually sell from, and nothing would look broken.
   * `IntegrationsService.disconnect` already resolves by connection state; this
   * is the other half of that rule.
   */
  async resolve(storeId?: string | null): Promise<Store> {
    // Training mode is checked BEFORE anything else, including an explicit id.
    // The promise the screen makes — "mexa em tudo, nada disso é real" — cannot
    // depend on the demo store merely happening to have no connection; it has to
    // be true of every request, whatever it asks for.
    if (isTrainingRequest()) return this.resolveTraining(storeId);

    if (storeId) {
      const store = await this.prisma.store.findUnique({ where: { id: storeId } });
      if (!store) throw new NotFoundException('Loja não encontrada.');
      return store;
    }

    const store =
      (await this.prisma.store.findFirst({
        where: { connection: { status: 'CONNECTED' } },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await this.prisma.store.findFirst({ orderBy: { createdAt: 'asc' } }));
    if (!store) {
      throw new NotFoundException(
        'Nenhuma loja conectada. Conecte a Nuvemshop em Configurações > Integrações.',
      );
    }
    return store;
  }

  /**
   * The demonstration store, and nothing else.
   *
   * A request that names a different store is REFUSED rather than quietly
   * redirected: silently answering about the demo store when the operator asked
   * about the real one would let them believe they edited what they typed.
   */
  private async resolveTraining(storeId?: string | null): Promise<Store> {
    const demo = await this.prisma.store.findFirst({
      where: { isDemo: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!demo) {
      throw new NotFoundException(
        'O modo treino precisa da loja de demonstração, que não existe neste banco. ' +
          'Rode o seed para criá-la.',
      );
    }

    if (storeId && storeId !== demo.id) {
      throw new BadRequestException(
        'No modo treino só é possível mexer na loja de demonstração. ' +
          'Saia do modo treino para operar a loja de verdade.',
      );
    }

    return demo;
  }

  /** Same as `resolve`, but returns null instead of throwing when empty. */
  async resolveOrNull(storeId?: string | null): Promise<Store | null> {
    try {
      return await this.resolve(storeId);
    } catch {
      return null;
    }
  }

  async requireId(storeId?: string | null): Promise<string> {
    return (await this.resolve(storeId)).id;
  }
}
