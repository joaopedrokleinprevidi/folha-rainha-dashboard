import { Module, forwardRef } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

/**
 * A read model over ProductVariant — no inventory table exists, and none
 * should.
 *
 * IntegrationsModule is imported only for `PlatformWriter`, which is
 * platform-agnostic, so this module still knows nothing about Nuvemshop.
 * forwardRef because IntegrationsModule already sits in a cycle with
 * SyncModule.
 */
@Module({
  imports: [forwardRef(() => IntegrationsModule)],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
