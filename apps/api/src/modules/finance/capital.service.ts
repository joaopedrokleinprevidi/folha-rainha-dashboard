import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type { CapitalMovementDto, CreateCapitalBody } from './finance.schemas';

/**
 * The owner putting their own money in, and taking it out.
 *
 * Deliberately NOT an expense. An aporte is not a cost — counting it as one
 * would make the store look like it lost money it never spent. It is also the
 * only honest alternative to what a beginner does otherwise: invent a MANUAL
 * order for the R$ 3.000 they put in, which the schema would happily accept and
 * which would then poison revenue, ticket médio and the month's goal.
 */
@Injectable()
export class CapitalService {
  private readonly logger = new Logger(CapitalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(storeId?: string): Promise<CapitalMovementDto[]> {
    const store = await this.storeScope.resolve(storeId);
    const rows = await this.prisma.capitalMovement.findMany({
      where: { storeId: store.id },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
    });

    return rows.map((row) => ({
      id: row.id,
      direction: row.direction,
      amount: Number(row.amount),
      occurredOn: row.occurredOn.toISOString(),
      notes: row.notes,
    }));
  }

  /** Everything the owner has moved, since the beginning. */
  async totals(storeId: string): Promise<{ contributions: number; withdrawals: number }> {
    const grouped = await this.prisma.capitalMovement.groupBy({
      by: ['direction'],
      where: { storeId },
      _sum: { amount: true },
    });

    const sumOf = (direction: 'CONTRIBUTION' | 'WITHDRAWAL'): number =>
      Number(grouped.find((row) => row.direction === direction)?._sum.amount ?? 0);

    return { contributions: sumOf('CONTRIBUTION'), withdrawals: sumOf('WITHDRAWAL') };
  }

  async create(body: CreateCapitalBody): Promise<CapitalMovementDto> {
    const store = await this.storeScope.resolve(body.storeId);

    const row = await this.prisma.capitalMovement.create({
      data: {
        storeId: store.id,
        direction: body.direction,
        amount: body.amount,
        occurredOn: body.occurredOn,
        notes: body.notes ?? null,
      },
    });

    this.logger.log(
      `${body.direction === 'CONTRIBUTION' ? 'Aporte' : 'Retirada'} de ${body.amount} registrado.`,
    );

    return {
      id: row.id,
      direction: row.direction,
      amount: Number(row.amount),
      occurredOn: row.occurredOn.toISOString(),
      notes: row.notes,
    };
  }

  async remove(id: string, storeId?: string): Promise<void> {
    const store = await this.storeScope.resolve(storeId);
    const existing = await this.prisma.capitalMovement.findFirst({
      where: { id, storeId: store.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Movimento não encontrado.');

    await this.prisma.capitalMovement.delete({ where: { id: existing.id } });
  }
}
