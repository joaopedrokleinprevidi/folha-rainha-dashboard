import { Module, forwardRef } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { SyncService } from './sync.service';

/**
 * The sync engine and the integrations module are deliberately circular: sync
 * needs an `AdapterProvider` (implemented by IntegrationsService) and the OAuth
 * callback needs to kick off a sync. forwardRef keeps that legal without
 * letting the engine import anything platform-specific.
 */
@Module({
  imports: [forwardRef(() => IntegrationsModule)],
  providers: [SyncService],
  exports: [SyncService],
})
export class SyncModule {}
