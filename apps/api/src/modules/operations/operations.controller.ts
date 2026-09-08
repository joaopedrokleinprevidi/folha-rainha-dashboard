import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { DeadStockService } from './dead-stock.service';
import { ExportService } from './export.service';
import { GoalService } from './goal.service';
import { LapsedCustomersService } from './lapsed-customers.service';
import {
  commissionsExportQuery,
  deadStockQuery,
  exportResourceParam,
  lapsedCustomersQuery,
  pickingListQuery,
  restockQuery,
  storeScopeQuery,
  type CommissionsExportQuery,
  type DeadStockQuery,
  type DeadStockResponse,
  type ExportResource,
  type GoalProgress,
  type LapsedCustomersQuery,
  type LapsedCustomersResponse,
  type PickingListQuery,
  type PickingListResponse,
  type RestockQuery,
  type RestockResponse,
  type StoreScopeQuery,
} from './operations.schemas';
import { PickingService } from './picking.service';
import { RestockService } from './restock.service';

/**
 * The six screens the store is run from. Served under the global 'api' prefix,
 * so these are /api/operations/*.
 */
@Controller('operations')
export class OperationsController {
  constructor(
    private readonly restock: RestockService,
    private readonly deadStock: DeadStockService,
    private readonly lapsedCustomers: LapsedCustomersService,
    private readonly picking: PickingService,
    private readonly goal: GoalService,
    private readonly exports: ExportService,
  ) {}

  @Get('restock')
  listRestock(
    @Query(new ZodValidationPipe(restockQuery)) query: RestockQuery,
  ): Promise<RestockResponse> {
    return this.restock.list(query);
  }

  @Get('dead-stock')
  listDeadStock(
    @Query(new ZodValidationPipe(deadStockQuery)) query: DeadStockQuery,
  ): Promise<DeadStockResponse> {
    return this.deadStock.list(query);
  }

  @Get('lapsed-customers')
  listLapsedCustomers(
    @Query(new ZodValidationPipe(lapsedCustomersQuery))
    query: LapsedCustomersQuery,
  ): Promise<LapsedCustomersResponse> {
    return this.lapsedCustomers.list(query);
  }

  @Get('picking-list')
  listPicking(
    @Query(new ZodValidationPipe(pickingListQuery)) query: PickingListQuery,
  ): Promise<PickingListResponse> {
    return this.picking.list(query);
  }

  @Get('goal')
  goalProgress(
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<GoalProgress> {
    return this.goal.progress(query);
  }

  /**
   * The one route here that does not answer JSON.
   *
   * `passthrough` lets Nest send the body while the headers stay ours: the
   * filename carries today's date and cannot be declared statically, and the
   * charset must be spelled out or a browser will guess it wrong. An unknown
   * resource never reaches the service — the enum rejects it as a 422 first.
   */
  @Get('export/:resource')
  async exportCsv(
    @Param('resource', new ZodValidationPipe(exportResourceParam))
    resource: ExportResource,
    @Query(new ZodValidationPipe(commissionsExportQuery))
    query: CommissionsExportQuery,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const file = await this.exports.build(resource, query);

    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );

    return file.content;
  }
}
