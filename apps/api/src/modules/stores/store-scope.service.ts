import { Injectable, NotFoundException } from '@nestjs/common';
import type { Store } from '@prisma/client';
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
   * @param storeId Optional, and always validated when present. When omitted
   *   the oldest store is used, which in single-tenant means the only one.
   */
  async resolve(storeId?: string | null): Promise<Store> {
    if (storeId) {
      const store = await this.prisma.store.findUnique({ where: { id: storeId } });
      if (!store) throw new NotFoundException('Loja não encontrada.');
      return store;
    }

    const store = await this.prisma.store.findFirst({
      orderBy: { createdAt: 'asc' },
    });
    if (!store) {
      throw new NotFoundException(
        'Nenhuma loja conectada. Conecte a Nuvemshop em Configurações > Integrações.',
      );
    }
    return store;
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
