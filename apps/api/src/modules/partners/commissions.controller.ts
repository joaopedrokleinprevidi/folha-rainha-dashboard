import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import {
  bulkCommissionStatusBody,
  listCommissionsQuery,
  payoutsQuery,
  storeScopeQuery,
  updateCommissionBody,
  type BulkCommissionStatusBody,
  type BulkCommissionStatusResult,
  type CommissionEntryDto,
  type CommissionsResponse,
  type ListCommissionsQuery,
  type PayoutRow,
  type PayoutsQuery,
  type StoreScopeQuery,
  type UpdateCommissionBody,
} from './partners.schemas';
import { PartnersService } from './partners.service';

/**
 * /api/commissions — the ledger and the payout sheet.
 *
 * It lives in PartnersModule rather than in the (global, controller-less)
 * CommissionsModule on purpose: the engine derives entries, this surface reads
 * and settles them, and an operator only ever reaches them through a partner.
 */
@Controller('commissions')
export class CommissionsController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listCommissionsQuery)) query: ListCommissionsQuery,
  ): Promise<CommissionsResponse> {
    return this.partners.listCommissions(query);
  }

  /** Declared before ':id' would ever be considered — Nest matches in order. */
  @Get('payouts')
  payouts(
    @Query(new ZodValidationPipe(payoutsQuery)) query: PayoutsQuery,
  ): Promise<PayoutRow[]> {
    return this.partners.payouts(query);
  }

  /**
   * The whole-month gesture. 200, not 201: it settles rows that already exist
   * and creates nothing.
   */
  @Post('bulk-status')
  @HttpCode(HttpStatus.OK)
  bulkStatus(
    @Body(new ZodValidationPipe(bulkCommissionStatusBody))
    body: BulkCommissionStatusBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<BulkCommissionStatusResult> {
    return this.partners.bulkUpdateCommissionStatus(body, query.storeId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCommissionBody)) body: UpdateCommissionBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<CommissionEntryDto> {
    return this.partners.updateCommission(id, body, query.storeId);
  }
}
