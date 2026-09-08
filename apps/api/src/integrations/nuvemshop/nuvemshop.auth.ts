import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import {
  NUVEMSHOP_ACCOUNT_BASE_URL,
  NUVEMSHOP_TOKEN_URL,
  REQUEST_TIMEOUT_MS,
  buildUserAgent,
} from './nuvemshop.constants';

/**
 * Nuvemshop grants long-lived tokens through a plain Authorization Code flow.
 *
 * Two things are unusual and worth remembering:
 *  - the redirect URI is configured in the Partner Portal, never sent here;
 *  - `user_id` in the token response IS the store id.
 *
 * Tokens do not expire, so there is no refresh path: a token is only ever
 * replaced by re-running this handshake.
 */

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  scope: z.string().nullish(),
  user_id: z.union([z.number(), z.string()]),
});

export interface NuvemshopTokenGrant {
  accessToken: string;
  scope: string | null;
  /** The platform store id. Always persisted as a string. */
  externalStoreId: string;
}

@Injectable()
export class NuvemshopAuthService {
  private readonly logger = new Logger(NuvemshopAuthService.name);

  constructor(@Inject(ENV) private readonly env: AppEnv) {}

  /** False when the app credentials are absent — the dashboard still runs. */
  isConfigured(): boolean {
    return Boolean(this.env.NUVEMSHOP_CLIENT_ID && this.env.NUVEMSHOP_CLIENT_SECRET);
  }

  /**
   * Where the merchant is sent to approve the app. `state` must be a
   * single-use CSRF value we can look up on the way back.
   */
  buildAuthorizationUrl(state: string): string {
    const appId = this.requireConfigured().clientId;
    const url = new URL(`${NUVEMSHOP_ACCOUNT_BASE_URL}/apps/${appId}/authorize`);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async exchangeCode(code: string): Promise<NuvemshopTokenGrant> {
    const { clientId, clientSecret } = this.requireConfigured();

    if (!code) {
      throw new BadRequestException('Código de autorização ausente.');
    }

    let response: Response;
    try {
      response = await fetch(NUVEMSHOP_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
          'User-Agent': buildUserAgent(this.env.NUVEMSHOP_APP_CONTACT),
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'authorization_code',
          code,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(
        `Token exchange transport failure: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadGatewayException(
        'Não foi possível falar com a Nuvemshop para concluir a conexão.',
      );
    }

    const payload = await readJson(response);

    if (!response.ok) {
      this.logger.error(
        `Token exchange rejected with ${response.status}: ${JSON.stringify(payload)}`,
      );
      throw new BadRequestException(
        'A Nuvemshop recusou o código de autorização. Tente conectar novamente.',
      );
    }

    const parsed = tokenResponseSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error(
        `Token exchange returned an unexpected shape: ${parsed.error.issues
          .map((issue) => `${issue.path.join('.')} ${issue.message}`)
          .join('; ')}`,
      );
      throw new BadGatewayException(
        'A Nuvemshop devolveu uma resposta inesperada na autorização.',
      );
    }

    return {
      accessToken: parsed.data.access_token,
      scope: parsed.data.scope ?? null,
      externalStoreId: String(parsed.data.user_id),
    };
  }

  private requireConfigured(): { clientId: string; clientSecret: string } {
    const clientId = this.env.NUVEMSHOP_CLIENT_ID;
    const clientSecret = this.env.NUVEMSHOP_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        'Integração com a Nuvemshop não configurada neste ambiente.',
      );
    }

    return { clientId, clientSecret };
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
