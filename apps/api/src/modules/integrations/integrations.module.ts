import { Module, forwardRef } from '@nestjs/common';
import { NuvemshopModule } from '../../integrations/nuvemshop';
import { AdapterProvider } from '../sync/sync.service';
import { SyncModule } from '../sync/sync.module';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';
import { PlatformWriter } from './platform-writer.service';
import { WebhooksController } from './webhooks.controller';

/**
 * The boundary module: it is the only place where a platform-specific module
 * is imported, and it hands the rest of the app an `AdapterProvider` that says
 * nothing about which platform is behind it.
 */
@Module({
  imports: [NuvemshopModule, forwardRef(() => SyncModule)],
  controllers: [IntegrationsController, WebhooksController],
  providers: [
    IntegrationsService,
    { provide: AdapterProvider, useExisting: IntegrationsService },
    PlatformWriter,
  ],
  exports: [IntegrationsService, AdapterProvider, PlatformWriter],
})
export class IntegrationsModule {}
