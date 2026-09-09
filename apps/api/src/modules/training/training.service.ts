import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';

/** What a reset removed, so the screen can say it out loud. */
export interface TrainingResetSummary {
  manualOrders: number;
  adjustments: number;
  expenses: number;
  capitalMovements: number;
  costRules: number;
}

/**
 * Putting the sandbox back the way it was.
 *
 * Deliberately narrow: it removes what the OPERATOR created while playing —
 * manual sales, per-order adjustments, expenses, capital movements and cost
 * rules — and leaves the demonstration catalog alone. That is the boundary the
 * name promises, and it is also the only one this service can honour honestly:
 * restoring an edited price or cost would mean regenerating the whole demo
 * dataset, which is the seed's job (`npm run db:seed -w @folha/api`).
 *
 * Everything here refuses to run against a store that is not the demonstration
 * one — the same guard the seed has, for the same reason.
 */
@Injectable()
export class TrainingService {
  private readonly logger = new Logger(TrainingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async reset(storeId?: string): Promise<TrainingResetSummary> {
    const store = await this.storeScope.resolve(storeId);

    // The scope service already refuses a real store while in training mode.
    // This second check is what protects the endpoint when it is NOT in
    // training mode — a reset aimed at the live store would delete every manual
    // sale the shop ever registered.
    if (!store.isDemo) {
      throw new BadRequestException(
        'O reset só existe para a loja de demonstração. Nada foi apagado.',
      );
    }

    const summary = await this.prisma.$transaction(async (tx) => {
      // Items, coupons and commissions hang off the order and go with it.
      const manualOrders = await tx.order.deleteMany({
        where: { storeId: store.id, source: 'MANUAL' },
      });
      const adjustments = await tx.orderAdjustment.deleteMany({
        where: { order: { storeId: store.id } },
      });
      const expenses = await tx.expense.deleteMany({ where: { storeId: store.id } });
      const capitalMovements = await tx.capitalMovement.deleteMany({
        where: { storeId: store.id },
      });
      const costRules = await tx.costRule.deleteMany({ where: { storeId: store.id } });

      return {
        manualOrders: manualOrders.count,
        adjustments: adjustments.count,
        expenses: expenses.count,
        capitalMovements: capitalMovements.count,
        costRules: costRules.count,
      };
    });

    this.logger.log(
      `Modo treino zerado: ${summary.manualOrders} venda(s) manual(is), ` +
        `${summary.expenses} gasto(s), ${summary.costRules} regra(s) de custo.`,
    );

    return summary;
  }
}
