import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { SyncStatus } from '@prisma/client';
import type { Response } from 'express';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { Public } from '../auth/auth.constants';
import {
  ConnectRequest,
  DisconnectQuery,
  SyncRunsQuery,
  TriggerSyncInput,
  connectRequestSchema,
  disconnectQuerySchema,
  oauthCallbackQuerySchema,
  syncRunsQuerySchema,
  triggerSyncSchema,
} from './integrations.schemas';
import {
  IntegrationStatus,
  IntegrationsService,
  OAuthCallbackError,
  SyncRunSummary,
} from './integrations.service';

/** Where the browser lands when the caller did not ask for anything else. */
const DEFAULT_RETURN_PATH = '/settings/integrations';

@Controller('integrations')
export class IntegrationsController {
  private readonly logger = new Logger(IntegrationsController.name);

  constructor(
    private readonly integrations: IntegrationsService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  @Get()
  status(): Promise<IntegrationStatus[]> {
    return this.integrations.getStatus();
  }

  @Get('sync-runs')
  syncRuns(
    @Query(new ZodValidationPipe(syncRunsQuerySchema)) query: SyncRunsQuery,
  ): Promise<SyncRunSummary[]> {
    return this.integrations.listSyncRuns(query.storeId, query.limit);
  }

  @Post('nuvemshop/connect')
  connect(
    @Body(new ZodValidationPipe(connectRequestSchema)) body: ConnectRequest,
  ): Promise<{ authorizationUrl: string }> {
    return this.integrations.startNuvemshopConnect(body.redirectTo);
  }

  /**
   * The platform sends the browser here, so it cannot be authenticated and it
   * must always answer with a redirect — a JSON error page would strand the
   * operator on an API URL.
   */
  @Public()
  @Get('nuvemshop/callback')
  async callback(
    @Query() rawQuery: Record<string, unknown>,
    @Res() res: Response,
  ): Promise<void> {
    const parsed = oauthCallbackQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      res.redirect(HttpStatus.FOUND, this.returnUrl(null, { error: 'missing_params' }));
      return;
    }

    try {
      const { redirectTo } = await this.integrations.completeNuvemshopCallback(
        parsed.data.code,
        parsed.data.state,
      );
      res.redirect(HttpStatus.FOUND, this.returnUrl(redirectTo, { connected: '1' }));
    } catch (error) {
      const code = error instanceof OAuthCallbackError ? error.code : 'connect_failed';
      this.logger.error(
        `Nuvemshop callback failed (${code})`,
        error instanceof Error ? error.stack : String(error),
      );
      res.redirect(HttpStatus.FOUND, this.returnUrl(null, { error: code }));
    }
  }

  /**
   * 200, not 202: the run finishes inside this request, so the response is the
   * outcome rather than a promise to do it later. Accepted-and-finish-later is
   * exactly the shape that silently did nothing on serverless.
   */
  @Post('nuvemshop/sync')
  @HttpCode(HttpStatus.OK)
  triggerSync(
    @Body(new ZodValidationPipe(triggerSyncSchema)) body: TriggerSyncInput,
  ): Promise<{ syncRunId: string; status: SyncStatus }> {
    return this.integrations.triggerSync(body.storeId, { full: body.full });
  }

  @Delete('nuvemshop')
  disconnect(
    @Query(new ZodValidationPipe(disconnectQuerySchema)) query: DisconnectQuery,
  ): Promise<IntegrationStatus[]> {
    return this.integrations.disconnect('NUVEMSHOP', query.storeId);
  }

  private returnUrl(path: string | null, params: Record<string, string>): string {
    const base = this.env.WEB_APP_URL.replace(/\/+$/, '');
    const url = new URL(`${base}${path ?? DEFAULT_RETURN_PATH}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }
}
