import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Platform, WebhookStatus } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { ParsedWebhookEvent } from '../../integrations/ecommerce/ecommerce-adapter.interface';
import {
  NUVEMSHOP_HMAC_HEADER,
  NuvemshopWebhookVerifier,
} from '../../integrations/nuvemshop';
import { Public } from '../auth/auth.constants';
import { SyncService } from '../sync/sync.service';
import { IntegrationsService } from './integrations.service';

@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly verifier: NuvemshopWebhookVerifier,
    private readonly sync: SyncService,
    private readonly integrations: IntegrationsService,
  ) {}

  /**
   * Nuvemshop retries anything that is not a fast 2xx, so this route answers
   * 200 for every outcome it can account for — the WebhookEvent row is the
   * audit trail, not the status code. The single exception is a bad signature,
   * which is answered 401 on purpose.
   *
   * Processing happens inline rather than in a detached promise: the API runs
   * on serverless functions, where work started after the response is not
   * guaranteed to finish. Re-fetching one resource is a single request.
   */
  @Public()
  @Post('nuvemshop')
  @HttpCode(HttpStatus.OK)
  async nuvemshop(
    @Req() req: RawBodyRequest<Request>,
    @Headers(NUVEMSHOP_HMAC_HEADER) signature?: string,
  ): Promise<{ received: true }> {
    const platform: Platform = 'NUVEMSHOP';

    // The signature covers the exact bytes that arrived; the parsed body has
    // already lost key order and whitespace, so it can never be re-serialised
    // faithfully. `rawBody: true` in main.ts is what makes this possible.
    const rawBody = req.rawBody ?? Buffer.alloc(0);
    const signatureValid = this.verifier.verifySignature(rawBody, signature);

    const payload = safeParseJson(rawBody);
    const parsed = signatureValid ? this.verifier.parseEvent(payload) : null;

    const event = await this.prisma.webhookEvent.create({
      data: {
        platform,
        event: parsed?.event ?? readEventName(payload),
        externalId: parsed?.externalResourceId ?? null,
        signatureValid,
        status: 'RECEIVED',
        payload: toJsonPayload(payload, rawBody),
      },
      select: { id: true },
    });

    if (!signatureValid) {
      await this.finish(event.id, 'FAILED', null, 'Assinatura inválida.');
      this.logger.warn('Rejected a Nuvemshop webhook with an invalid signature');
      throw new UnauthorizedException('Assinatura inválida.');
    }

    if (!parsed) {
      await this.finish(event.id, 'IGNORED', null, 'Payload não reconhecido.');
      return { received: true };
    }

    const store = await this.prisma.store.findUnique({
      where: { platform_externalId: { platform, externalId: parsed.externalStoreId } },
      select: { id: true },
    });

    if (!store) {
      await this.finish(event.id, 'IGNORED', null, 'Loja desconhecida.');
      return { received: true };
    }

    try {
      const status = await this.handle(store.id, parsed);
      await this.finish(event.id, status, store.id, null);
    } catch (error) {
      const message = describeError(error);
      this.logger.error(`Webhook ${parsed.event} failed: ${message}`);
      await this.finish(event.id, 'FAILED', store.id, message);
    }

    return { received: true };
  }

  /**
   * The payload is only ever used to learn WHICH resource changed. Its contents
   * are re-fetched from the API so that a replayed or out-of-order delivery can
   * never write stale data over fresh data.
   */
  private async handle(storeId: string, parsed: ParsedWebhookEvent): Promise<WebhookStatus> {
    const { event, externalResourceId } = parsed;

    if (event === 'app/uninstalled') {
      await this.integrations.markDisconnected(storeId, 'Aplicativo desinstalado na loja.');
      return 'PROCESSED';
    }

    if (!externalResourceId) return 'IGNORED';

    if (event === 'product/deleted') {
      await this.sync.archiveProduct(storeId, externalResourceId);
      return 'PROCESSED';
    }

    if (event.startsWith('order/')) {
      const found = await this.sync.syncOrder(storeId, externalResourceId);
      return found ? 'PROCESSED' : 'IGNORED';
    }

    if (event.startsWith('product/')) {
      const found = await this.sync.syncProduct(storeId, externalResourceId);
      return found ? 'PROCESSED' : 'IGNORED';
    }

    // Category, LGPD/GDPR redaction and app lifecycle events we do not act on.
    return 'IGNORED';
  }

  private async finish(
    id: string,
    status: WebhookStatus,
    storeId: string | null,
    error: string | null,
  ): Promise<void> {
    await this.prisma.webhookEvent.update({
      where: { id },
      data: {
        status,
        storeId,
        error: error ? error.slice(0, 2000) : null,
        processedAt: new Date(),
      },
    });
  }
}

// --- Helpers ---------------------------------------------------------------

function safeParseJson(raw: Buffer): unknown {
  try {
    const text = raw.toString('utf8');
    return text.length > 0 ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Best-effort label for an unverified payload, purely for the audit trail. */
function readEventName(payload: unknown): string {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const value = (payload as Record<string, unknown>).event;
    if (typeof value === 'string' && value.length > 0) return value.slice(0, 120);
  }
  return 'unknown';
}

function toJsonPayload(payload: unknown, raw: Buffer): Prisma.InputJsonValue {
  if (payload && typeof payload === 'object') {
    return payload as Prisma.InputJsonValue;
  }
  return { raw: raw.toString('utf8').slice(0, 10_000) };
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
