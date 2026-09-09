import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { Page } from '../../domain/ecommerce/types/pagination';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { CostRulesService } from './cost-rules.service';
import { FeeRulesService, type PaymentFeeRuleDto } from './fee-rules.service';
import {
  createCostRuleBody,
  createFeeRuleBody,
  listCostsQuery,
  priceSheetQuery,
  pricingOverviewQuery,
  productProfitQuery,
  storeScopeQuery,
  updateCostRuleBody,
  updateCostsBody,
  updateFeeRuleBody,
  type CostRuleDto,
  type CreateCostRuleBody,
  type CreateFeeRuleBody,
  type ListCostsQuery,
  type PriceSheetQuery,
  type PricingOverviewQuery,
  type ProductProfitQuery,
  type StoreScopeQuery,
  type UpdateCostRuleBody,
  type UpdateCostsBody,
  type UpdateFeeRuleBody,
} from './pricing.schemas';
import {
  PricingService,
  type CostsResponse,
  type PriceSheet,
  type PricingOverview,
  type ProductProfitRow,
} from './pricing.service';

/** Served under the global 'api' prefix, so these are /api/pricing/*. */
@Controller('pricing')
export class PricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly feeRules: FeeRulesService,
    private readonly costRules: CostRulesService,
  ) {}

  @Get('overview')
  overview(
    @Query(new ZodValidationPipe(pricingOverviewQuery)) query: PricingOverviewQuery,
  ): Promise<PricingOverview> {
    return this.pricing.overview(query);
  }

  @Get('products')
  products(
    @Query(new ZodValidationPipe(productProfitQuery)) query: ProductProfitQuery,
  ): Promise<Page<ProductProfitRow>> {
    return this.pricing.products(query);
  }

  @Get('costs')
  costs(
    @Query(new ZodValidationPipe(listCostsQuery)) query: ListCostsQuery,
  ): Promise<CostsResponse> {
    return this.pricing.costs(query);
  }

  /**
   * Quanto cobrar por uma variacao, e o que sobra em cada forma de pagamento.
   *
   * Somente leitura, e de proposito: a ficha responde um "e se", nao muda preco
   * nem na loja nem aqui.
   */
  @Get('price-sheet')
  priceSheet(
    @Query(new ZodValidationPipe(priceSheetQuery)) query: PriceSheetQuery,
  ): Promise<PriceSheet> {
    return this.pricing.priceSheet(query);
  }

  @Patch('costs')
  updateCosts(
    @Body(new ZodValidationPipe(updateCostsBody)) body: UpdateCostsBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<{ updated: number }> {
    return this.pricing.updateCosts(body, query.storeId);
  }

  @Get('fee-rules')
  listFeeRules(
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PaymentFeeRuleDto[]> {
    return this.feeRules.list(query.storeId);
  }

  @Post('fee-rules')
  createFeeRule(
    @Body(new ZodValidationPipe(createFeeRuleBody)) body: CreateFeeRuleBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PaymentFeeRuleDto> {
    return this.feeRules.create(body, query.storeId);
  }

  /** Declared before ':id' would ever be considered — Nest matches in order. */
  @Post('fee-rules/seed-brazil')
  seedBrazilFeeRules(
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PaymentFeeRuleDto[]> {
    return this.feeRules.seedBrazil(query.storeId);
  }

  @Patch('fee-rules/:id')
  updateFeeRule(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateFeeRuleBody)) body: UpdateFeeRuleBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PaymentFeeRuleDto> {
    return this.feeRules.update(id, body, query.storeId);
  }

  @Delete('fee-rules/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeFeeRule(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.feeRules.remove(id, query.storeId);
  }

  // --- Cost rules -----------------------------------------------------------

  @Get('cost-rules')
  listCostRules(
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<CostRuleDto[]> {
    return this.costRules.list(query.storeId);
  }

  /** The categories the catalog actually uses, for the scope picker. */
  @Get('cost-rules/categories')
  listCategories(
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<string[]> {
    return this.costRules.categories(query.storeId);
  }

  @Post('cost-rules')
  createCostRule(
    @Body(new ZodValidationPipe(createCostRuleBody)) body: CreateCostRuleBody,
  ): Promise<CostRuleDto> {
    return this.costRules.create(body);
  }

  @Patch('cost-rules/:id')
  updateCostRule(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCostRuleBody)) body: UpdateCostRuleBody,
  ): Promise<CostRuleDto> {
    return this.costRules.update(id, body);
  }

  @Delete('cost-rules/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeCostRule(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.costRules.remove(id, query.storeId);
  }
}
