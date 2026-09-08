import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  forwardRef,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type {
  ConnectionStatus,
  Platform,
  SyncRun,
  SyncStatus,
  SyncTrigger,
} from '@prisma/client';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { EcommerceAdapter } from '../../integrations/ecommerce/ecommerce-adapter.interface';
// The ONLY import of a platform-specific symbol outside src/integrations.
// Everything below funnels it through `switch (store.platform)`, so a
// ShopifyAdapterFactory is a new case here and nothing else changes.
import {
  NuvemshopAdapterFactory,
  NuvemshopAuthService,
} from '../../integrations/nuvemshop';
import { StoreScopeService } from '../stores/store-scope.service';
import { AdapterProvider, SyncService, SyncStats } from '../sync/sync.service';

/** Mirrors `SyncRunSummary` in apps/web/types/api.ts. */
export interface SyncRunSummary {
  id: string;
  trigger: SyncTrigger;
  status: SyncStatus;
  resource: string;
  startedAt: string;
  finishedAt: string | null;
  stats: SyncStats | null;
  error: string | null;
}

/** Mirrors `IntegrationStatus` in apps/web/types/api.ts. */
export interface IntegrationStatus {
  platform: Platform;
  configured: boolean;
  connected: boolean;
  status: ConnectionStatus | null;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  scope: string | null;
  connectedAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastSyncRun: SyncRunSummary | null;
}

/**
 * Carries a short, safe code back to the callback controller so the browser is
 * redirected to `?error=<code>` instead of ever seeing a stack trace.
 */
export class OAuthCallbackError extends Error {
  constructor(readonly code: string, message?: string) {
    super(message ?? code);
    this.name = 'OAuthCallbackError';
  }
}

/**
 * Platform-neutral result of an OAuth exchange. Every platform's auth service
 * returns this shape, so `persistConnection` never has to know whose it is.
 */
interface PlatformTokenGrant {
  accessToken: string;
  scope: string | null;
  externalStoreId: string;
}

/** Platforms this build can connect. Adding one starts here. */
const SUPPORTED_PLATFORMS: Platform[] = ['NUVEMSHOP'];

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class IntegrationsService implements AdapterProvider {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly storeScope: StoreScopeService,
    private readonly nuvemshopAdapters: NuvemshopAdapterFactory,
    private readonly nuvemshopAuth: NuvemshopAuthService,
    @Inject(forwardRef(() => SyncService))
    private readonly sync: SyncService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  // --- AdapterProvider -----------------------------------------------------

  async getAdapter(storeId: string): Promise<EcommerceAdapter> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: {
        id: true,
        platform: true,
        externalId: true,
        connection: { select: { status: true, accessTokenCipher: true } },
      },
    });

    if (!store) throw new NotFoundException('Loja não encontrada.');

    const connection = store.connection;
    if (!connection || !connection.accessTokenCipher) {
      throw new ServiceUnavailableException(
        'Loja sem integração ativa. Conecte a plataforma em Configurações > Integrações.',
      );
    }
    if (connection.status !== 'CONNECTED') {
      throw new ServiceUnavailableException(
        'A integração está desconectada. Reconecte a loja para sincronizar.',
      );
    }

    let accessToken: string;
    try {
      accessToken = this.crypto.decrypt(connection.accessTokenCipher);
    } catch {
      throw new ServiceUnavailableException(
        'Não foi possível ler as credenciais da loja. Reconecte a integração.',
      );
    }

    switch (store.platform) {
      case 'NUVEMSHOP':
        return this.nuvemshopAdapters.create({
          externalStoreId: store.externalId,
          accessToken,
        });
      default:
        throw new ServiceUnavailableException(
          `A plataforma ${store.platform} ainda não é suportada.`,
        );
    }
  }

  // --- Status --------------------------------------------------------------

  async getStatus(): Promise<IntegrationStatus[]> {
    return Promise.all(SUPPORTED_PLATFORMS.map((platform) => this.statusFor(platform)));
  }

  private async statusFor(platform: Platform): Promise<IntegrationStatus> {
    const select = {
      id: true,
      name: true,
      domain: true,
      lastSyncedAt: true,
      connection: {
        select: { status: true, scope: true, connectedAt: true, lastError: true },
      },
    } satisfies Prisma.StoreSelect;

    // Resolve by connection state, never by age.
    //
    // The seeded demo store is also a NUVEMSHOP row and is older than the real
    // one, so picking the oldest would keep showing the demo after the operator
    // connects their account — and would point "Desconectar" at the wrong
    // store, leaving a live, non-expiring token impossible to revoke from the
    // UI. A connected store always wins; age only breaks ties among the rest.
    const store =
      (await this.prisma.store.findFirst({
        where: { platform, connection: { status: 'CONNECTED' } },
        orderBy: { createdAt: 'desc' },
        select,
      })) ??
      (await this.prisma.store.findFirst({
        where: { platform },
        orderBy: { createdAt: 'asc' },
        select,
      }));

    const lastRun = store
      ? await this.prisma.syncRun.findFirst({
          where: { storeId: store.id },
          orderBy: { startedAt: 'desc' },
        })
      : null;

    const connection = store?.connection ?? null;

    return {
      platform,
      configured: this.isConfigured(platform),
      connected: connection?.status === 'CONNECTED',
      status: connection?.status ?? null,
      storeId: store?.id ?? null,
      storeName: store?.name ?? null,
      storeDomain: store?.domain ?? null,
      scope: connection?.scope ?? null,
      connectedAt: connection?.connectedAt ? connection.connectedAt.toISOString() : null,
      lastSyncedAt: store?.lastSyncedAt ? store.lastSyncedAt.toISOString() : null,
      lastError: connection?.lastError ?? null,
      lastSyncRun: lastRun ? toSyncRunSummary(lastRun) : null,
    };
  }

  isConfigured(platform: Platform): boolean {
    switch (platform) {
      case 'NUVEMSHOP':
        return this.nuvemshopAuth.isConfigured();
      default:
        return false;
    }
  }

  // --- OAuth ---------------------------------------------------------------

  async startNuvemshopConnect(redirectTo?: string): Promise<{ authorizationUrl: string }> {
    if (!this.isConfigured('NUVEMSHOP')) {
      throw new ConflictException(
        'Credenciais da Nuvemshop não configuradas no servidor. Defina NUVEMSHOP_CLIENT_ID e NUVEMSHOP_CLIENT_SECRET.',
      );
    }

    const state = randomBytes(32).toString('hex');
    await this.prisma.oAuthState.create({
      data: {
        state,
        platform: 'NUVEMSHOP',
        redirectTo: redirectTo ?? null,
        expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
      },
    });

    return { authorizationUrl: this.nuvemshopAuth.buildAuthorizationUrl(state) };
  }

  /**
   * Finishes the handshake. Every failure here is thrown as an
   * OAuthCallbackError so the controller can answer with a redirect.
   */
  async completeNuvemshopCallback(
    code: string,
    state: string,
  ): Promise<{ storeId: string; redirectTo: string | null }> {
    const stateRow = await this.prisma.oAuthState.findUnique({ where: { state } });

    if (!stateRow || stateRow.platform !== 'NUVEMSHOP') {
      throw new OAuthCallbackError('invalid_state');
    }
    if (stateRow.consumedAt) {
      throw new OAuthCallbackError('state_already_used');
    }
    if (stateRow.expiresAt.getTime() < Date.now()) {
      throw new OAuthCallbackError('expired_state');
    }

    // Consumed before the exchange, and as a compare-and-swap: the state is
    // single use, so two callbacks racing on the same row must not both win.
    const consumed = await this.prisma.oAuthState.updateMany({
      where: { id: stateRow.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) {
      throw new OAuthCallbackError('state_already_used');
    }

    let grant: PlatformTokenGrant;
    try {
      grant = await this.nuvemshopAuth.exchangeCode(code);
    } catch (error) {
      this.logger.error(`Nuvemshop token exchange failed: ${describeError(error)}`);
      throw new OAuthCallbackError('exchange_failed');
    }

    const storeId = await this.persistConnection('NUVEMSHOP', grant);

    // Named before the redirect so the settings screen never shows a
    // placeholder. Best effort: a failure here is fixed by the initial sync.
    try {
      await this.sync.syncStoreProfile(storeId);
    } catch (error) {
      this.logger.warn(`Could not read the store profile: ${describeError(error)}`);
    }

    await this.registerWebhooks(storeId);

    // No sync is started here, on purpose.
    //
    // A first pull takes as long as the catalog takes, and this request owes the
    // browser a redirect. Starting it detached was the old answer and it did not
    // survive contact with serverless — the work died with the response and the
    // run sat at RUNNING forever. Running it inline would put the whole catalog
    // inside the redirect, against a function that is killed at 60s.
    //
    // So the store lands connected and empty, and the integrations screen asks
    // for the first sync. An empty dashboard that says "sincronize" is honest;
    // one filled with demo data because a background job silently died is not.

    return { storeId, redirectTo: stateRow.redirectTo };
  }

  private async persistConnection(
    platform: Platform,
    grant: PlatformTokenGrant,
  ): Promise<string> {
    const cipher = this.crypto.encrypt(grant.accessToken);

    const store = await this.prisma.store.upsert({
      where: { platform_externalId: { platform, externalId: grant.externalStoreId } },
      // Reconnecting an existing store must not reset the operator's settings,
      // so `update` touches nothing — the profile sync refreshes the rest.
      create: { platform, externalId: grant.externalStoreId, name: 'Loja' },
      update: {},
      select: { id: true },
    });

    await this.prisma.storeConnection.upsert({
      where: { storeId: store.id },
      create: {
        storeId: store.id,
        platform,
        accessTokenCipher: cipher,
        scope: grant.scope,
        externalUserId: grant.externalStoreId,
        status: 'CONNECTED',
        connectedAt: new Date(),
      },
      update: {
        platform,
        accessTokenCipher: cipher,
        scope: grant.scope,
        externalUserId: grant.externalStoreId,
        status: 'CONNECTED',
        lastError: null,
        connectedAt: new Date(),
        disconnectedAt: null,
      },
    });

    return store.id;
  }

  // --- Webhooks ------------------------------------------------------------

  /** Public URL the platform posts to. One path per platform. */
  webhookUrl(platform: Platform): string {
    const base = this.env.API_PUBLIC_URL.replace(/\/+$/, '');
    return `${base}/api/webhooks/${platform.toLowerCase()}`;
  }

  /** Best effort: a store that cannot receive webhooks still syncs on demand. */
  private async registerWebhooks(storeId: string): Promise<void> {
    try {
      const adapter = await this.getAdapter(storeId);
      if (!adapter.capabilities.webhooks || !adapter.registerWebhooks) return;

      const registered = await adapter.registerWebhooks(this.webhookUrl(adapter.platform));
      this.logger.log(`Registered ${registered.length} webhook(s) for store ${storeId}`);
    } catch (error) {
      this.logger.warn(`Webhook registration failed: ${describeError(error)}`);
    }
  }

  private async deleteWebhooks(storeId: string): Promise<void> {
    try {
      const adapter = await this.getAdapter(storeId);
      if (!adapter.capabilities.webhooks || !adapter.listWebhooks || !adapter.deleteWebhook) {
        return;
      }

      const target = this.webhookUrl(adapter.platform);
      const registered = await adapter.listWebhooks();
      const ours = registered.filter((hook) => hook.url === target);

      for (const hook of ours) {
        await adapter.deleteWebhook(hook.externalId);
      }
      this.logger.log(`Removed ${ours.length} webhook(s) for store ${storeId}`);
    } catch (error) {
      this.logger.warn(`Webhook removal failed: ${describeError(error)}`);
    }
  }

  // --- Sync surface --------------------------------------------------------

  async triggerSync(
    storeId?: string,
    options: { full?: boolean } = {},
  ): Promise<{ syncRunId: string; status: SyncStatus }> {
    const store = await this.storeScope.resolve(storeId);

    // Fails fast with a clear 503 instead of producing a FAILED run.
    await this.getAdapter(store.id);

    const running = await this.sync.findRunningSync(store.id);
    if (running) {
      throw new ConflictException(
        'Já existe uma sincronização em andamento. Aguarde ela terminar.',
      );
    }

    // Runs to completion inside this request. The operator clicked "sincronizar"
    // and waiting is the honest answer — the alternative, answering 202 and
    // finishing later, is the shape that silently did nothing in production.
    const run = await this.sync.syncStore(store.id, 'MANUAL', {
      full: options.full ?? false,
    });
    return { syncRunId: run.id, status: run.status };
  }

  async listSyncRuns(storeId?: string, limit = 20): Promise<SyncRunSummary[]> {
    const store = await this.storeScope.resolveOrNull(storeId);
    if (!store) return [];

    const runs = await this.prisma.syncRun.findMany({
      where: { storeId: store.id },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });

    return runs.map(toSyncRunSummary);
  }

  // --- Disconnect ----------------------------------------------------------

  /** Keeps every synced row; only the credentials go away. */
  async disconnect(platform: Platform, storeId?: string): Promise<IntegrationStatus[]> {
    // Same rule as statusFor: without it, "Desconectar" would target the demo
    // store and silently leave the real store's token live.
    const store = storeId
      ? await this.prisma.store.findUnique({ where: { id: storeId }, select: { id: true } })
      : ((await this.prisma.store.findFirst({
          where: { platform, connection: { status: 'CONNECTED' } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })) ??
        (await this.prisma.store.findFirst({
          where: { platform, connection: { isNot: null } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })));

    if (!store) throw new NotFoundException('Nenhuma loja conectada para esta plataforma.');

    // While the token is still readable.
    await this.deleteWebhooks(store.id);

    await this.prisma.storeConnection.updateMany({
      where: { storeId: store.id },
      data: {
        status: 'DISCONNECTED',
        accessTokenCipher: '',
        disconnectedAt: new Date(),
        lastError: null,
      },
    });

    this.logger.log(`Store ${store.id} disconnected from ${platform}`);
    return this.getStatus();
  }

  /** Called by the webhook handler when the app is uninstalled upstream. */
  async markDisconnected(storeId: string, reason: string): Promise<void> {
    await this.prisma.storeConnection.updateMany({
      where: { storeId },
      data: {
        status: 'DISCONNECTED',
        accessTokenCipher: '',
        disconnectedAt: new Date(),
        lastError: reason,
      },
    });
  }
}

// --- Helpers ---------------------------------------------------------------

function toSyncRunSummary(run: SyncRun): SyncRunSummary {
  return {
    id: run.id,
    trigger: run.trigger,
    status: run.status,
    resource: run.resource,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
    stats: normalizeStats(run.stats),
    error: run.error,
  };
}

/** `stats` is Json in the database; only well-formed counters reach the API. */
function normalizeStats(value: unknown): SyncStats | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const out: SyncStats = {};
  for (const [resource, counters] of Object.entries(value as Record<string, unknown>)) {
    if (!counters || typeof counters !== 'object') continue;
    const record = counters as Record<string, unknown>;
    out[resource] = {
      created: toCount(record.created),
      updated: toCount(record.updated),
      failed: toCount(record.failed),
    };
  }

  return Object.keys(out).length > 0 ? out : null;
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
