import { Controller, Get, Query } from '@nestjs/common';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import {
  analyticsRangeQuery,
  revenueSeriesQuery,
  topProductsQuery,
  type AnalyticsRangeQuery,
  type RevenueSeriesQuery,
  type TopProductsQuery,
} from './analytics.schemas';
import {
  AnalyticsService,
  type AnalyticsOverview,
  type CustomerAnalytics,
  type RevenueSeries,
  type TopProduct,
} from './analytics.service';

/** Served under the global 'api' prefix, so these are /api/analytics/*. */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  overview(
    @Query(new ZodValidationPipe(analyticsRangeQuery)) query: AnalyticsRangeQuery,
  ): Promise<AnalyticsOverview> {
    return this.analytics.overview(query);
  }

  @Get('revenue')
  revenue(
    @Query(new ZodValidationPipe(revenueSeriesQuery)) query: RevenueSeriesQuery,
  ): Promise<RevenueSeries> {
    return this.analytics.revenueSeries(query);
  }

  @Get('top-products')
  topProducts(
    @Query(new ZodValidationPipe(topProductsQuery)) query: TopProductsQuery,
  ): Promise<TopProduct[]> {
    return this.analytics.topProducts(query);
  }

  @Get('customers')
  customers(
    @Query(new ZodValidationPipe(analyticsRangeQuery)) query: AnalyticsRangeQuery,
  ): Promise<CustomerAnalytics> {
    return this.analytics.customerAnalytics(query);
  }
}
