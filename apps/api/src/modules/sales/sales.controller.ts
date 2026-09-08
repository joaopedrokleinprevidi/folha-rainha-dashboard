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
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import type { OrderDetail } from '../orders/orders.schemas';
import { AdjustmentsService } from './adjustments.service';
import {
  createAdjustmentBody,
  createManualSaleBody,
  storeScopeQuery,
  updateManualSaleBody,
  type CreateAdjustmentBody,
  type CreateManualSaleBody,
  type OrderAdjustmentDto,
  type StoreScopeQuery,
  type UpdateManualSaleBody,
} from './sales.schemas';
import { SalesService } from './sales.service';

/**
 * Manual sales. Served under the global 'api' prefix, so these are /api/sales.
 *
 * A created sale is answered with the ordinary `OrderDetail` on purpose: once
 * it exists it is a sale like any other, and the dashboard should not need a
 * second shape — or a second screen — to read it.
 */
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(createManualSaleBody)) body: CreateManualSaleBody,
  ): Promise<OrderDetail> {
    return this.sales.create(body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateManualSaleBody)) body: UpdateManualSaleBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<OrderDetail> {
    return this.sales.update(id, body, query.storeId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.sales.remove(id, query.storeId);
  }
}

/**
 * Adjustments hang off the resources they describe rather than off a prefix of
 * their own, because that is how they are actually read: from the order that
 * cost the money, and from the product that keeps costing it.
 *
 * No controller prefix — each route declares its full path. Nest matches on
 * segment count, so `orders/:orderId/adjustments` never shadows (nor is
 * shadowed by) the orders module's own `orders/:id`.
 */
@Controller()
export class AdjustmentsController {
  constructor(private readonly adjustments: AdjustmentsService) {}

  @Get('orders/:orderId/adjustments')
  listForOrder(
    @Param('orderId') orderId: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<OrderAdjustmentDto[]> {
    return this.adjustments.listForOrder(orderId, query.storeId);
  }

  @Post('orders/:orderId/adjustments')
  create(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(createAdjustmentBody)) body: CreateAdjustmentBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<OrderAdjustmentDto> {
    return this.adjustments.create(orderId, body, query.storeId);
  }

  @Delete('adjustments/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.adjustments.remove(id, query.storeId);
  }

  /** The product's history of surprises — why `productId` is worth linking. */
  @Get('products/:productId/adjustments')
  listForProduct(
    @Param('productId') productId: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<OrderAdjustmentDto[]> {
    return this.adjustments.listForProduct(productId, query.storeId);
  }
}
