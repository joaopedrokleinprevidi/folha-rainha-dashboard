import 'reflect-metadata';
import type { Request, Response } from 'express';
import { createApp } from './main';

/**
 * Serverless adapter.
 *
 * Nest is booted once per warm instance and the Express handler is reused, so
 * only a cold start pays the initialisation cost. Concurrent cold requests
 * share a single in-flight promise rather than each building their own app.
 */
let handlerPromise: Promise<(req: Request, res: Response) => void> | null = null;

async function buildHandler(): Promise<(req: Request, res: Response) => void> {
  const app = await createApp();
  await app.init();
  return app.getHttpAdapter().getInstance();
}

export default async function handler(req: Request, res: Response): Promise<void> {
  handlerPromise ??= buildHandler().catch((error) => {
    // Do not cache a failed boot: the next request should retry.
    handlerPromise = null;
    throw error;
  });

  const expressApp = await handlerPromise;
  expressApp(req, res);
}
