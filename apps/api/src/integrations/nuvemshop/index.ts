/**
 * Public surface of the Nuvemshop integration.
 *
 * The rest of the API imports from here (or from `nuvemshop.module`) and from
 * nowhere else inside this folder. Raw payload types, the HTTP client and the
 * mappers stay private to the integration on purpose: the day a second
 * platform arrives, only this file has to keep its shape.
 */

export { NuvemshopModule, NuvemshopAdapterFactory } from './nuvemshop.module';
export type { NuvemshopAdapterInput } from './nuvemshop.module';
export { NuvemshopAuthService } from './nuvemshop.auth';
export type { NuvemshopTokenGrant } from './nuvemshop.auth';
export { NuvemshopWebhookVerifier } from './nuvemshop.webhooks';
export { NuvemshopAdapter } from './nuvemshop.adapter';
export { NuvemshopApiError } from './nuvemshop.client';
export {
  NUVEMSHOP_HMAC_HEADER,
  NUVEMSHOP_WEBHOOK_EVENTS,
  DEFAULT_PER_PAGE as NUVEMSHOP_SYNC_PER_PAGE,
} from './nuvemshop.constants';
export type { NuvemshopWebhookEvent } from './nuvemshop.constants';
