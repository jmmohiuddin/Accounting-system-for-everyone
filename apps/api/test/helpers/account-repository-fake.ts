import { vi } from 'vitest';
import type { AccountRepository } from '../../src/repositories/account-repository/types.js';

/**
 * The Chart-of-Accounts WRITE half of `AccountRepository`, as inert stubs.
 *
 * Exists because the repository grew `create`/`update`/`archive`/`unarchive`/
 * `findChildren` when the chart stopped being read-only (FR-10, closing audit
 * finding AUD-26), and roughly a dozen unit suites fake this interface while
 * caring about none of those methods. Without a shared default, every one of
 * them has to be edited each time the interface grows — which is exactly the
 * churn that tempts someone to loosen the fake to `as unknown as` and lose
 * the type safety that makes these fakes worth having.
 *
 * Each stub REJECTS rather than returning a plausible empty value. A suite
 * that does not exercise writes should fail loudly if it somehow reaches one,
 * rather than quietly proceeding on a fabricated account.
 */
export function fakeAccountWrites(): Pick<
  AccountRepository,
  'create' | 'update' | 'archive' | 'unarchive' | 'findChildren'
> {
  const unexpected = (method: string) => async () => {
    throw new Error(
      `AccountRepository.${method} was called by a suite that does not stub it. ` +
        'If this write is part of what you are testing, stub it explicitly.',
    );
  };
  return {
    create: vi.fn(unexpected('create')),
    update: vi.fn(unexpected('update')),
    archive: vi.fn(unexpected('archive')),
    unarchive: vi.fn(unexpected('unarchive')),
    findChildren: vi.fn(async () => []),
  };
}
