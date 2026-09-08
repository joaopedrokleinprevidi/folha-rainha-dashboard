import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { StoreSummary, StoresService, UpdateStoreInput } from './stores.service';

const updateStoreSchema = z.object({
  lowStockThreshold: z.coerce.number().int().min(0).max(10_000).optional(),
});

const currentStoreQuerySchema = z.object({
  storeId: z.string().min(1).optional(),
});

@Controller('stores')
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @Get()
  list(): Promise<StoreSummary[]> {
    return this.stores.list();
  }

  @Get('current')
  current(
    @Query(new ZodValidationPipe(currentStoreQuerySchema))
    query: { storeId?: string },
  ): Promise<StoreSummary> {
    return this.stores.current(query.storeId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateStoreSchema)) body: UpdateStoreInput,
  ): Promise<StoreSummary> {
    return this.stores.update(id, body);
  }
}
