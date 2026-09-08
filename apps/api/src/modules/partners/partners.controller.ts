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
import {
  createPartnerBody,
  listPartnersQuery,
  storeScopeQuery,
  updatePartnerBody,
  type CreatePartnerBody,
  type ListPartnersQuery,
  type PartnerDetail,
  type PartnerListItem,
  type StoreScopeQuery,
  type UpdatePartnerBody,
} from './partners.schemas';
import { PartnersService } from './partners.service';

/**
 * Served under the global 'api' prefix, so these are /api/partners/*.
 *
 * Partners exist in no storefront API — they are the people who sell for the
 * store, and the whole record is ours. Nothing here is ever pushed outward,
 * which is why this controller needs no platform writer.
 */
@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listPartnersQuery)) query: ListPartnersQuery,
  ): Promise<Page<PartnerListItem>> {
    return this.partners.list(query);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PartnerDetail> {
    return this.partners.get(id, query.storeId);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createPartnerBody)) body: CreatePartnerBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PartnerDetail> {
    return this.partners.create(body, query.storeId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePartnerBody)) body: UpdatePartnerBody,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<PartnerDetail> {
    return this.partners.update(id, body, query.storeId);
  }

  /**
   * 409 when the partner already has PAID commissions: money that left the
   * account has to keep something explaining it. The service raises that, and
   * the operator unlinks the coupons or deactivates the partner instead.
   */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.partners.remove(id, query.storeId);
  }
}
