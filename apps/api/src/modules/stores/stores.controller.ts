import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { StoreSummary, StoresService, UpdateStoreInput } from './stores.service';

const updateStoreSchema = z.object({
  lowStockThreshold: z.coerce.number().int().min(0).max(10_000).optional(),
  /** null clears the target; the dashboard then prompts instead of drawing a bar. */
  monthlyRevenueGoal: z
    .preprocess(
      (value) => (value === '' ? null : value),
      z.coerce.number().min(0).max(100_000_000).nullish(),
    )
    .optional(),
  /**
   * What the owner pays themselves per month. Null clears it, and the month's
   * result then says out loud that it is pricing their work at zero — which is
   * what makes every margin on the pricing screen fiction.
   */
  ownerMonthlySalary: z
    .preprocess(
      (value) => (value === '' ? null : value),
      z.coerce.number().min(0).max(100_000_000).nullish(),
    )
    .optional(),
  shippingIsPassThrough: z.coerce.boolean().optional(),
  deadStockDays: z.coerce.number().int().min(1).max(3650).optional(),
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
