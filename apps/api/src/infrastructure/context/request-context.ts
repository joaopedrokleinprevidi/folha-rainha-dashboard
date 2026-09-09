import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * What the current request is, beyond its parameters.
 *
 * Training mode has to reach every query in the application, and the only thing
 * every query already has in common is `StoreScopeService`. Threading a flag
 * through 24 services and every method signature would be a change nobody could
 * verify; making `StoreScopeService` request-scoped would cascade that scope to
 * all 24 of them, re-instantiating the graph on every call.
 *
 * `AsyncLocalStorage` is the third option: the middleware opens a context around
 * the request, and the one place that resolves a store reads it. Nothing else in
 * the codebase learns that training mode exists.
 */
export interface RequestContext {
  /**
   * True while this request must be answered from the demonstration store.
   * Set from the `x-store-mode` header, never from a body or a query string —
   * a mode that a form could set is a mode that a stale form can flip.
   */
  training: boolean;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` with `context` visible to everything it awaits. */
export function runInRequestContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

/**
 * Whether the current request is in training mode.
 *
 * Defaults to false outside a request — a job, a script or a test is never
 * training, and defaulting the other way would let a cron write to a store the
 * operator was only playing with.
 */
export function isTrainingRequest(): boolean {
  return storage.getStore()?.training ?? false;
}

/** The header the dashboard sends. Public so the middleware and tests agree. */
export const STORE_MODE_HEADER = 'x-store-mode';
export const TRAINING_MODE = 'training';
