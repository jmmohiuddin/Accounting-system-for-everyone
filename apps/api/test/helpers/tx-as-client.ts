import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Every Core Engine service's `db` constructor parameter accepts a
 * `PrismaClient` and opens its OWN `db.$transaction(...)` internally
 * (serializable, per Development Specification §2.2) when a caller doesn't
 * hand it one directly. That is correct in production, but it means a
 * service under test would open a real, separate transaction on the
 * top-level `prisma` client — escaping (and actually committing outside)
 * this project's standard `withRollback` test wrapper (db-test.ts), which
 * only rolls back ITS OWN transaction.
 *
 * `txAsClient` closes that gap without changing any service's public
 * signature: it wraps an already-open `Prisma.TransactionClient` (the `tx`
 * a test already has from `withRollback`) so that when a service calls
 * `db.$transaction(fn)`, `fn` simply runs against the SAME `tx` instead of
 * opening a new one. Every other Prisma method (`.journalEntry`,
 * `.account`, `.moneyAccount`, etc.) is proxied straight through
 * unchanged, since `Prisma.TransactionClient` already has the same shape
 * for those. Array-form `$transaction([...])` is intentionally not
 * supported here — no service in this codebase uses it.
 */
export function txAsClient(tx: Prisma.TransactionClient): PrismaClient {
  return new Proxy(tx as unknown as PrismaClient, {
    get(target, prop, receiver) {
      if (prop === '$transaction') {
        return async (fnOrArray: unknown, _options?: unknown) => {
          if (typeof fnOrArray !== 'function') {
            throw new Error(
              'txAsClient: array-form $transaction([...]) is not supported in tests — ' +
                'no service in this codebase uses it.',
            );
          }
          return (fnOrArray as (tx: Prisma.TransactionClient) => unknown)(tx);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}
