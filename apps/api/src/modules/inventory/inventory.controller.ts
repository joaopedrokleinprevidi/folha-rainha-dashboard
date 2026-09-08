import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { CurrentUser, type AuthenticatedUser } from '../auth/auth.constants';
import {
  listInventoryQuery,
  storeScopeQuery,
  updateStockBody,
  type ListInventoryQuery,
  type StoreScopeQuery,
  type UpdateStockBody,
} from './inventory.schemas';
import {
  InventoryService,
  type InventoryResponse,
  type InventoryRow,
} from './inventory.service';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listInventoryQuery)) query: ListInventoryQuery,
  ): Promise<InventoryResponse> {
    return this.inventory.list(query);
  }

  @Patch(':variantId')
  updateStock(
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(updateStockBody)) body: UpdateStockBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<InventoryRow> {
    return this.inventory.updateStock(variantId, body.stock, query.storeId, {
      userId: user.id,
    });
  }
}
