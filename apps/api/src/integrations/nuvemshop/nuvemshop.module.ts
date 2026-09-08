import { Inject, Injectable, Module } from '@nestjs/common';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import { NuvemshopAdapter } from './nuvemshop.adapter';
import { NuvemshopAuthService } from './nuvemshop.auth';
import { NuvemshopClient } from './nuvemshop.client';
import { buildUserAgent } from './nuvemshop.constants';
import { NuvemshopWebhookVerifier } from './nuvemshop.webhooks';

// Re-exported so a consumer can import the module and everything it provides
// from a single path.
export { NuvemshopAuthService } from './nuvemshop.auth';
export { NuvemshopWebhookVerifier } from './nuvemshop.webhooks';
export { NuvemshopAdapter } from './nuvemshop.adapter';
export type { NuvemshopTokenGrant } from './nuvemshop.auth';

export interface NuvemshopAdapterInput {
  /** The platform store id, as returned by the OAuth exchange (`user_id`). */
  externalStoreId: string;
  /** Already decrypted. Nothing in this folder touches the cipher. */
  accessToken: string;
}

/**
 * Builds a per-store adapter.
 *
 * An adapter cannot be a singleton: it carries the credentials and the
 * rate-limit queue of exactly one store. The factory is the singleton, and it
 * is the only thing the sync and integrations modules ever need to inject.
 */
@Injectable()
export class NuvemshopAdapterFactory {
  constructor(@Inject(ENV) private readonly env: AppEnv) {}

  create(input: NuvemshopAdapterInput): NuvemshopAdapter {
    const client = new NuvemshopClient({
      storeId: input.externalStoreId,
      accessToken: input.accessToken,
      apiVersion: this.env.NUVEMSHOP_API_VERSION,
      userAgent: buildUserAgent(this.env.NUVEMSHOP_APP_CONTACT),
    });

    return new NuvemshopAdapter(client);
  }
}

/**
 * The Nuvemshop integration, exposed to the rest of the API through exactly
 * three providers. Nothing else in this folder is importable by the core.
 */
@Module({
  providers: [NuvemshopAuthService, NuvemshopWebhookVerifier, NuvemshopAdapterFactory],
  exports: [NuvemshopAuthService, NuvemshopWebhookVerifier, NuvemshopAdapterFactory],
})
export class NuvemshopModule {}
