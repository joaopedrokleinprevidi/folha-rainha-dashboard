import { Global, Module } from '@nestjs/common';
import { StoresController } from './stores.controller';
import { StoresService } from './stores.service';
import { StoreScopeService } from './store-scope.service';

/**
 * Global because every feature module needs StoreScopeService to scope its
 * queries, and re-importing it everywhere adds noise without adding safety.
 */
@Global()
@Module({
  controllers: [StoresController],
  providers: [StoresService, StoreScopeService],
  exports: [StoresService, StoreScopeService],
})
export class StoresModule {}
