import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Ambient per-request identity, carried on AsyncLocalStorage so DOMAIN
 * EVENTS can stamp the request/correlation id of the operation that caused
 * them WITHOUT services (which publish the events) ever knowing HTTP
 * exists. The request-context plugin enters this context at the top of
 * every request; anything published deeper in that async chain — service,
 * repository callback, post-commit hook — reads it from here.
 *
 * Outside a request (CLI, tests, startup), there is simply no store and
 * event envelopes carry nulls — never fabricated ids.
 */
export interface RequestContext {
  requestId: string;
  correlationId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Binds the context to the remainder of the current async chain. */
export function enterRequestContext(context: RequestContext): void {
  storage.enterWith(context);
}

export function currentRequestContext(): RequestContext | undefined {
  return storage.getStore();
}
