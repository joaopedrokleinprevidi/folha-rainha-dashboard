import { z } from 'zod';

/**
 * Request shapes for the integration surface.
 *
 * `redirectTo` is restricted to an app-relative path on purpose: it is echoed
 * into a redirect at the end of the OAuth dance, and accepting an absolute URL
 * there would turn the callback into an open redirector.
 */
const relativePath = z
  .string()
  .max(512)
  .refine((value) => value.startsWith('/') && !value.startsWith('//'), {
    message: 'redirectTo deve ser um caminho relativo, começando com "/".',
  });

export const connectRequestSchema = z
  .object({
    redirectTo: relativePath.optional(),
  })
  .default({});

export type ConnectRequest = z.infer<typeof connectRequestSchema>;

/**
 * The callback is NOT validated through a pipe: a rejected query must still end
 * as a redirect back to the dashboard, never as a JSON error page. The
 * controller runs `safeParse` itself.
 */
export const oauthCallbackQuerySchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
});

export type OAuthCallbackQuery = z.infer<typeof oauthCallbackQuerySchema>;

/**
 * `z.coerce.boolean()` is not usable here: it is `Boolean(value)`, so the
 * string "false" would come out true.
 */
const booleanFlag = z.preprocess((value) => {
  if (typeof value === 'string') {
    if (['false', '0', 'no', ''].includes(value.toLowerCase())) return false;
    if (['true', '1', 'yes'].includes(value.toLowerCase())) return true;
  }
  return value;
}, z.boolean());

export const triggerSyncSchema = z
  .object({
    storeId: z.string().min(1).optional(),
    /** Ignores the incremental watermark and re-pulls everything. */
    full: booleanFlag.optional(),
  })
  .default({});

export type TriggerSyncInput = z.infer<typeof triggerSyncSchema>;

export const syncRunsQuerySchema = z.object({
  storeId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type SyncRunsQuery = z.infer<typeof syncRunsQuerySchema>;

export const disconnectQuerySchema = z.object({
  storeId: z.string().min(1).optional(),
});

export type DisconnectQuery = z.infer<typeof disconnectQuerySchema>;
