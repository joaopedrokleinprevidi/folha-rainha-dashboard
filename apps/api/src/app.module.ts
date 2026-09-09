import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RequestContextMiddleware } from './infrastructure/context/request-context.middleware';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/jwt-auth.guard';
import { CommissionsModule } from './modules/commissions/commissions.module';
import { CustomersModule } from './modules/customers/customers.module';
import { HealthModule } from './modules/health/health.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OperationsModule } from './modules/operations/operations.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PartnersModule } from './modules/partners/partners.module';
import { FinanceModule } from './modules/finance/finance.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { ProductsModule } from './modules/products/products.module';
import { SalesModule } from './modules/sales/sales.module';
import { StoresModule } from './modules/stores/stores.module';
import { SyncModule } from './modules/sync/sync.module';
import { TrainingModule } from './modules/training/training.module';

@Module({
  imports: [
    InfrastructureModule,
    AuthModule,
    HealthModule,
    StoresModule,
    // Global: the commission ledger is derived state that the sync, the partner
    // screens and a manual sale all have to keep honest, so it is registered
    // before anything that recalculates it.
    CommissionsModule,
    ProductsModule,
    OrdersModule,
    SalesModule,
    CustomersModule,
    InventoryModule,
    AnalyticsModule,
    PricingModule,
    FinanceModule,
    PartnersModule,
    OperationsModule,
    SyncModule,
    IntegrationsModule,
    TrainingModule,
  ],
  providers: [
    // Authentication is on by default; `@Public()` is the explicit exception.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule implements NestModule {
  /**
   * Wraps every request in its context BEFORE anything else reads it.
   *
   * Applied to '*' on purpose: training mode has to hold for the whole request
   * or it holds for none of it, and a route added later must inherit it without
   * anyone remembering to opt in.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
