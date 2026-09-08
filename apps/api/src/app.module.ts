import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/jwt-auth.guard';
import { CustomersModule } from './modules/customers/customers.module';
import { HealthModule } from './modules/health/health.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ProductsModule } from './modules/products/products.module';
import { StoresModule } from './modules/stores/stores.module';
import { SyncModule } from './modules/sync/sync.module';

@Module({
  imports: [
    InfrastructureModule,
    AuthModule,
    HealthModule,
    StoresModule,
    ProductsModule,
    OrdersModule,
    CustomersModule,
    InventoryModule,
    AnalyticsModule,
    SyncModule,
    IntegrationsModule,
  ],
  providers: [
    // Authentication is on by default; `@Public()` is the explicit exception.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
