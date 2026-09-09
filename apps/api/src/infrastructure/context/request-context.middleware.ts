import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { STORE_MODE_HEADER, TRAINING_MODE, runInRequestContext } from './request-context';

/**
 * Opens the request context around everything the request does.
 *
 * `next()` is called INSIDE `run`, which is what makes the context visible to
 * every await further down — the controller, the services, and the one place
 * that resolves a store. Calling it outside would leave the store empty and
 * training mode would silently do nothing.
 *
 * The mode comes from a header and never from a query string or a body: a mode
 * a form can set is a mode a stale form can flip, and this one decides whether
 * an edit reaches a real storefront.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    const mode = req.headers[STORE_MODE_HEADER];
    const training = (Array.isArray(mode) ? mode[0] : mode) === TRAINING_MODE;

    runInRequestContext({ training }, next);
  }
}
