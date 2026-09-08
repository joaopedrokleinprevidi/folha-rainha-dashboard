import { Module } from '@nestjs/common';
import { CommissionsController } from './commissions.controller';
import { CouponsController } from './coupons.controller';
import { CouponsService } from './coupons.service';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';

/**
 * Partners, the coupons attributed to them and their commission ledger.
 *
 * Imports nothing: PrismaService and StoreScopeService come from global modules
 * (InfrastructureModule / StoresModule) and CommissionEngineService from the
 * @Global CommissionsModule. Nothing platform-specific is reachable from here,
 * and nothing needs to be — a coupon is synced by whatever adapter the store
 * runs, while who gets paid for it exists only in this core.
 */
@Module({
  controllers: [PartnersController, CouponsController, CommissionsController],
  providers: [PartnersService, CouponsService],
  exports: [PartnersService, CouponsService],
})
export class PartnersModule {}
