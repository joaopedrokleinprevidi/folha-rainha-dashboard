import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Platform } from '../../domain/ecommerce/entities';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import {
  ParsedWebhookEvent,
  WebhookVerifier,
} from '../ecommerce/ecommerce-adapter.interface';

/**
 * Nuvemshop signs every webhook with an HMAC-SHA256 of the RAW request body,
 * keyed by the app client_secret, in the `x-linkedstore-hmac-sha256` header.
 *
 * Two rules this class exists to enforce:
 *  - the hash must be taken over the exact bytes received, never over a
 *    re-serialised object (key order and whitespace would differ);
 *  - verification never throws. A missing secret, a missing header or a
 *    malformed payload is simply "not verified", so the controller can record
 *    the attempt and answer 401 instead of 500.
 */

const webhookPayloadSchema = z.object({
  store_id: z.union([z.number(), z.string()]),
  event: z.string().min(1),
  id: z.union([z.number(), z.string()]).nullish(),
});

@Injectable()
export class NuvemshopWebhookVerifier implements WebhookVerifier {
  readonly platform: Platform = 'NUVEMSHOP';

  private readonly logger = new Logger(NuvemshopWebhookVerifier.name);

  constructor(@Inject(ENV) private readonly env: AppEnv) {}

  verifySignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean {
    const secret = this.env.NUVEMSHOP_CLIENT_SECRET;
    if (!secret) {
      this.logger.warn('Webhook received but NUVEMSHOP_CLIENT_SECRET is not set.');
      return false;
    }

    const provided = signatureHeader?.trim();
    if (!provided) return false;

    try {
      const body = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
      const digest = createHmac('sha256', secret).update(body).digest();

      // The header is documented as hex; base64 is accepted defensively
      // because it costs nothing and both are constant-time compared.
      return (
        safeEquals(provided.toLowerCase(), digest.toString('hex')) ||
        safeEquals(provided, digest.toString('base64'))
      );
    } catch (error) {
      this.logger.error(
        `Webhook signature check failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  parseEvent(payload: unknown): ParsedWebhookEvent | null {
    const parsed = webhookPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.warn('Webhook payload did not match the expected shape.');
      return null;
    }

    const { store_id, event, id } = parsed.data;

    return {
      event,
      externalStoreId: String(store_id),
      externalResourceId: id === null || id === undefined ? null : String(id),
    };
  }
}

/** Constant-time comparison that tolerates a length mismatch. */
function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
