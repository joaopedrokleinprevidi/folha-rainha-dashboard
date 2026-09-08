import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../auth/auth.constants';
import type { Page } from '../../domain/ecommerce/types/pagination';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import {
  listProductsQuery,
  storeScopeQuery,
  updateProductBody,
  updateVariantBody,
  type ListProductsQuery,
  type StoreScopeQuery,
  type UpdateProductBody,
  type UpdateVariantBody,
} from './products.schemas';
import {
  ProductsService,
  type ProductDetail,
  type ProductListItem,
} from './products.service';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listProductsQuery)) query: ListProductsQuery,
  ): Promise<Page<ProductListItem>> {
    return this.products.list(query);
  }

  @Get(':id')
  get(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<ProductDetail> {
    return this.products.get(id, query.storeId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProductBody)) body: UpdateProductBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductDetail> {
    return this.products.update(id, body, query.storeId, { userId: user.id });
  }

  @Patch(':id/variants/:variantId')
  updateVariant(
    @Param('id') id: string,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(updateVariantBody)) body: UpdateVariantBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductDetail> {
    return this.products.updateVariant(id, variantId, body, query.storeId, {
      userId: user.id,
    });
  }
}
