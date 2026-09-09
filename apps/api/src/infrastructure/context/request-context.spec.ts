import type { NextFunction, Request, Response } from 'express';
import { isTrainingRequest, runInRequestContext } from './request-context';
import { RequestContextMiddleware } from './request-context.middleware';

/**
 * The wiring between "the browser said training" and "the store resolver knows".
 *
 * Both halves are covered elsewhere — the header is set by `apiFetch`, and
 * `StoreScopeService` is tested against the context directly. What only this
 * file can catch is the middleware calling `next()` OUTSIDE the context, which
 * type-checks, runs, and silently makes training mode do nothing at all.
 */

function run(headers: Record<string, string | string[]>): {
  seenInsideNext: boolean;
  seenAfter: boolean;
} {
  const middleware = new RequestContextMiddleware();
  let seenInsideNext = false;

  middleware.use({ headers } as unknown as Request, {} as Response, (() => {
    seenInsideNext = isTrainingRequest();
  }) as NextFunction);

  return { seenInsideNext, seenAfter: isTrainingRequest() };
}

describe('RequestContextMiddleware', () => {
  it('makes training visible to everything the request goes on to do', () => {
    expect(run({ 'x-store-mode': 'training' }).seenInsideNext).toBe(true);
  });

  it('leaves a request without the header alone', () => {
    expect(run({}).seenInsideNext).toBe(false);
  });

  it('ignores a header that says anything else', () => {
    expect(run({ 'x-store-mode': 'producao' }).seenInsideNext).toBe(false);
  });

  /** Express hands a repeated header over as an array. */
  it('reads the first value when the header arrives repeated', () => {
    expect(run({ 'x-store-mode': ['training', 'whatever'] }).seenInsideNext).toBe(true);
  });

  /**
   * The context must not survive the request. A leaked flag would put a later
   * request — or a cron — into a store the operator was only playing with.
   */
  it('does not leak out of the request', () => {
    expect(run({ 'x-store-mode': 'training' }).seenAfter).toBe(false);
  });
});

describe('isTrainingRequest outside a request', () => {
  it('is false, so a job or a script is never training', () => {
    expect(isTrainingRequest()).toBe(false);
  });

  it('follows the context it was given', () => {
    expect(runInRequestContext({ training: true }, () => isTrainingRequest())).toBe(true);
    expect(runInRequestContext({ training: false }, () => isTrainingRequest())).toBe(false);
  });
});
