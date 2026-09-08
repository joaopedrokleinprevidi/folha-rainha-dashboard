import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module';
import { CapitalService } from './capital.service';
import { ExpensesService } from './expenses.service';
import { FinanceController } from './finance.controller';
import { ResultService } from './result.service';

/**
 * The month's result, and how much of the owner's own money is still inside.
 *
 * `PricingModule` is imported for one reason: `ResultService` asks
 * `PricingService.overview` for the sales half rather than growing a second
 * copy of the profit engine. Everything else here is ours in full — no platform
 * reports an expense or an aporte — so nothing in this module knows or cares
 * which storefront the store runs on.
 */
@Module({
  imports: [PricingModule],
  controllers: [FinanceController],
  providers: [ResultService, ExpensesService, CapitalService],
  exports: [ExpensesService, CapitalService],
})
export class FinanceModule {}
