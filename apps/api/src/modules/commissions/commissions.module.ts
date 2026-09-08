import { Global, Module } from '@nestjs/common';
import { CommissionEngineService } from './commission-engine.service';

/**
 * The commission ledger engine.
 *
 * Global because the ledger is derived state that several unrelated flows have
 * to keep honest — the sync engine after a pull, the partner screens after an
 * operator edits a coupon — and none of them should have to know how the ledger
 * is wired, nor import each other to get at it.
 *
 * No controller lives here on purpose: commissions are read and settled through
 * the partners module, which owns that surface.
 */
@Global()
@Module({
  providers: [CommissionEngineService],
  exports: [CommissionEngineService],
})
export class CommissionsModule {}
