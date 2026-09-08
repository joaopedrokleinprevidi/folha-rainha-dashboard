import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import type { Page } from '../../domain/ecommerce/types/pagination';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { CouponsService } from './coupons.service';
import {
  listCouponsQuery,
  storeScopeQuery,
  updateCouponBody,
  type CouponDto,
  type ListCouponsQuery,
  type StoreScopeQuery,
  type UpdateCouponBody,
} from './partners.schemas';

/**
 * /api/coupons — the read side is a mirror of what the platform synced, and the
 * only writable fields are the three we own: partner, commission basis and
 * rate. There is deliberately no create/delete here; coupons are created on the
 * storefront and arrive through the adapter.
 */
@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listCouponsQuery)) query: ListCouponsQuery,
  ): Promise<Page<CouponDto>> {
    return this.coupons.list(query);
  }

  /** Rewrites the ledger for the coupon, so the numbers follow the new rate. */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCouponBody)) body: UpdateCouponBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<CouponDto> {
    return this.coupons.update(id, body, query.storeId);
  }
}
