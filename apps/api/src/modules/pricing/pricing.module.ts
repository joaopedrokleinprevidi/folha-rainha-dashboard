import { Module } from '@nestjs/common';
import { FeeRulesService } from './fee-rules.service';
import { PricingController } from './pricing.controller';
import { PricingService } from './pricing.service';

/**
 * The HTTP surface of `domain/pricing/profit.ts`.
 *
 * PrismaService and StoreScopeService both come from global modules
 * (InfrastructureModule / StoresModule), so nothing needs importing here. Costs
 * are ours and are never written back to the platform, which is why this module
 * — unlike Inventory — has no reason to reach for PlatformWriter.
 */
@Module({
  controllers: [PricingController],
  providers: [PricingService, FeeRulesService],
  exports: [PricingService, FeeRulesService],
})
export class PricingModule {}
