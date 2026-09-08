import { Module } from '@nestjs/common';
import { DeadStockService } from './dead-stock.service';
import { ExportService } from './export.service';
import { GoalService } from './goal.service';
import { LapsedCustomersService } from './lapsed-customers.service';
import { OperationsController } from './operations.controller';
import { PickingService } from './picking.service';
import { RestockService } from './restock.service';

/**
 * Running the store: what to buy, what is not selling, who stopped buying, what
 * to pick today, how the month is going, and everything in a spreadsheet.
 *
 * It imports nothing. PrismaService and StoreScopeService both come from global
 * modules (InfrastructureModule / StoresModule), and every service here reads
 * the normalised models only — no adapter, no platform, no writes. That is what
 * makes these six screens survive a move to Shopify untouched.
 */
@Module({
  controllers: [OperationsController],
  providers: [
    RestockService,
    DeadStockService,
    LapsedCustomersService,
    PickingService,
    GoalService,
    ExportService,
  ],
  exports: [
    RestockService,
    DeadStockService,
    LapsedCustomersService,
    PickingService,
    GoalService,
    ExportService,
  ],
})
export class OperationsModule {}
