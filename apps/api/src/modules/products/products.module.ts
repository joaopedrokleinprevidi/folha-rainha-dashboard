import { Module, forwardRef } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

/**
 * The catalog read/write surface over the normalised Prisma models.
 *
 * Exported so that IntegrationsModule can reuse the same write path when it
 * pushes an edit back to the source platform; nothing platform-specific is
 * allowed on this side of the boundary.
 */
@Module({
  // Only for `PlatformWriter`, which is platform-agnostic. forwardRef because
  // IntegrationsModule already sits in a cycle with SyncModule.
  imports: [forwardRef(() => IntegrationsModule)],
  controllers: [ProductsController],
  providers: [ProductsService],
  exports: [ProductsService],
})
export class ProductsModule {}
