import { Module } from '@nestjs/common';
import { AdjustmentsService } from './adjustments.service';
import { AdjustmentsController, SalesController } from './sales.controller';
import { SalesService } from './sales.service';

/**
 * Sales the platform never saw, and the costs no platform reports.
 *
 * Nothing here imports an adapter, and nothing here knows which storefront the
 * store runs on: a manual sale and an adjustment are ours in full, and both
 * keep working unchanged the day the store moves to Shopify.
 *
 * PrismaService, StoreScopeService and CommissionEngineService all come from
 * global modules (Infrastructure, Stores, Commissions), so there is nothing to
 * import.
 */
@Module({
  controllers: [SalesController, AdjustmentsController],
  providers: [SalesService, AdjustmentsService],
  exports: [SalesService, AdjustmentsService],
})
export class SalesModule {}
