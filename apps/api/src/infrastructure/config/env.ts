import { z } from 'zod';

/**
 * Every environment variable the API reads, validated once at boot.
 *
 * Anything the app cannot run without is required here so a misconfigured
 * deploy fails loudly at startup instead of quietly at the first request.
 * Nuvemshop credentials are optional on purpose: the dashboard is fully
 * usable (demo store, login, all screens) before the store is connected.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  /** Unpooled connection. Prisma migrations cannot run through pgbouncer. */
  DIRECT_URL: z.string().optional(),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),

  /** 32 bytes, hex encoded: `openssl rand -hex 32`. Encrypts platform tokens. */
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex characters (32 bytes)'),

  /** Public URL of the dashboard. Used for CORS and OAuth redirects back. */
  WEB_APP_URL: z.string().url().default('http://localhost:3000'),
  /** Public URL of this API. Used to build the OAuth callback + webhook URLs. */
  API_PUBLIC_URL: z.string().url().default('http://localhost:3333'),
  /** Extra allowed origins, comma separated (preview deploys, etc). */
  EXTRA_CORS_ORIGINS: z.string().default(''),

  /**
   * The kill switch for everything this dashboard sends OUT to a platform.
   *
   * Set it to false and every price, stock and product write becomes a no-op
   * that is recorded as BLOCKED — the dashboard stays fully readable. It
   * defaults to true so that turning it on is never a deploy step, but it is
   * the only way to stop outbound writes without disconnecting the store and
   * losing the credentials.
   */
  PLATFORM_WRITES_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /**
   * Ceiling on writes leaving for one store per minute.
   *
   * Nothing else bounds them: the client's request spacing is per-instance and
   * a fresh client is built for every push, so N concurrent edits mean N
   * concurrent requests. A store this size never legitimately writes more than
   * a handful a minute, and a run away loop is exactly what this must survive.
   */
  PLATFORM_WRITE_MAX_PER_MINUTE: z.coerce.number().int().positive().default(60),

  NUVEMSHOP_CLIENT_ID: z.string().optional(),
  NUVEMSHOP_CLIENT_SECRET: z.string().optional(),
  /** Contact required by Nuvemshop in the User-Agent header. */
  NUVEMSHOP_APP_CONTACT: z.string().default('suporte@jkenterprises.com.br'),
  NUVEMSHOP_API_VERSION: z.string().default('2025-03'),

  SEED_ADMIN_EMAIL: z.string().email().default('admin@lojafolharainha.com.br'),
  /**
   * No default on purpose. A default here is an admin password published in the
   * repository: a deploy that forgot to set it would hand a working login to
   * anyone who read the source. The API does not need this value to run — only
   * the seed does — so the seed is where a missing value must fail loudly.
   */
  SEED_ADMIN_PASSWORD: z.string().min(8).optional(),
  SEED_ADMIN_NAME: z.string().default('Administrador'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cached: AppEnv | null = null;

export function loadEnv(): AppEnv {
  if (cached) return cached;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  cached = parsed.data;
  return cached;
}

/** Test helper — drops the memoised value so a new process env is re-read. */
export function resetEnvCache(): void {
  cached = null;
}

export const ENV = Symbol('APP_ENV');

export function allowedOrigins(env: AppEnv): string[] {
  const extra = env.EXTRA_CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return Array.from(new Set([env.WEB_APP_URL, ...extra]));
}
