import { Controller, Get, Param, Query } from '@nestjs/common';
import type { Page } from '../../domain/ecommerce/types/pagination';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import {
  customerScopeQuerySchema,
  listCustomersQuerySchema,
  type CustomerDetail,
  type CustomerListItem,
  type CustomerScopeQuery,
  type ListCustomersQuery,
} from './customers.schemas';
import { CustomersService } from './customers.service';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listCustomersQuerySchema))
    query: ListCustomersQuery,
  ): Promise<Page<CustomerListItem>> {
    return this.customers.list(query);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(customerScopeQuerySchema))
    query: CustomerScopeQuery,
  ): Promise<CustomerDetail> {
    return this.customers.findOne(id, query.storeId);
  }
}
