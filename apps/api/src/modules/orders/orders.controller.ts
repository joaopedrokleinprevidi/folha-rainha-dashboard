import { Controller, Get, Param, Query } from '@nestjs/common';
import type { Page } from '../../domain/ecommerce/types/pagination';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import {
  listOrdersQuerySchema,
  orderScopeQuerySchema,
  type ListOrdersQuery,
  type OrderDetail,
  type OrderListItem,
  type OrderScopeQuery,
} from './orders.schemas';
import { OrdersService } from './orders.service';

/**
 * Read-only by design: the MVP never mutates an order. Fulfilment and payment
 * changes belong on the platform side, and mirroring them here would create a
 * second source of truth for money.
 */
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listOrdersQuerySchema)) query: ListOrdersQuery,
  ): Promise<Page<OrderListItem>> {
    return this.orders.list(query);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(orderScopeQuerySchema)) query: OrderScopeQuery,
  ): Promise<OrderDetail> {
    return this.orders.findOne(id, query.storeId);
  }
}
