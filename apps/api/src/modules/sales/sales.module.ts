import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { AdjustmentsService } from './adjustments.service';
import { AdjustmentsController, SalesController } from './sales.controller';
import { SalesService } from './sales.service';

/**
 * Sales the platform never saw, and the costs no platform reports.
 *
 * Nothing here knows WHICH storefront the store runs on: a manual sale and an
 * adjustment are ours in full, and both keep working unchanged the day the
 * store moves to Shopify.
 *
 * `IntegrationsModule` is imported only for `PlatformWriter`, which is
 * platform-agnostic — the same reason InventoryModule imports it. A counter
 * sale has to lower the shelf on the storefront too, or the next sync
 * overwrites the decrement and it disappears without an error anywhere.
 *
 * PrismaService, StoreScopeService and CommissionEngineService all come from
 * global modules (Infrastructure, Stores, Commissions).
 */
@Module({
  imports: [IntegrationsModule],
  controllers: [SalesController, AdjustmentsController],
  providers: [SalesService, AdjustmentsService],
  exports: [SalesService, AdjustmentsService],
})
export class SalesModule {}
