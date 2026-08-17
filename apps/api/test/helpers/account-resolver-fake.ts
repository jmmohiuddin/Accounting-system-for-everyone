import { vi } from 'vitest';
import type { Account, AccountRole } from '@prisma/client';
import { AccountRoleNotBoundError } from '../../src/services/account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../../src/services/account-resolver/types.js';

/**
 * The one `AccountResolver` test double.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * Nine service test files each built their own, by hand, in `beforeEach` —
 * the same four `vi.fn()`s, the same `AccountRoleNotBoundError` for an
 * unbound role, the same ad-hoc `resolveMany` loop. Adding one method to
 * the interface (`tryResolve`, for the periodic COGS worksheet) broke all
 * nine at once, and the fix in each was the same line.
 *
 * That is the signal this file answers. A shared double means the NEXT
 * method on the interface costs one edit here rather than nine scattered
 * ones, and — more importantly — it means every service test agrees about
 * what the resolver DOES, instead of nine slightly different opinions
 * drifting apart. Two of the nine already had `resolveMany` fakes that
 * behaved subtly differently from the real one.
 *
 * ── What it is faithful about, deliberately ────────────────────────────
 *
 * A test double that is more forgiving than the real thing hides the bugs
 * it exists to catch, so this one is not forgiving:
 *
 *   - an unbound role throws `AccountRoleNotBoundError`, exactly as the
 *     real resolver does, not a generic Error and not `undefined`;
 *   - `resolveMany` reports EVERY missing role at once, which is the
 *     behaviour the real one documents and the reason it exists;
 *   - `tryResolve` returns `null` for an unbound role rather than throwing,
 *     because that is its whole point — and it still throws for a per-owner
 *     role, because that is a caller mistake rather than an absence.
 *
 * Every method is a `vi.fn`, so a test that needs to assert a call, or to
 * override one method for one case, still can.
 */
export interface FakeAccountResolver extends AccountResolver {
  resolve: ReturnType<typeof vi.fn>;
  tryResolve: ReturnType<typeof vi.fn>;
  resolveForOwner: ReturnType<typeof vi.fn>;
  resolveMany: ReturnType<typeof vi.fn>;
  verifyRolesBound: ReturnType<typeof vi.fn>;
  /** Bind or rebind a role mid-test — for the case where a chart gains an
   * account partway through a scenario. */
  bind(role: AccountRole, account: Account): void;
  /** Remove a role, to drive the "chart is missing an account" path. */
  unbind(role: AccountRole): void;
}

/** The two roles the real resolver refuses to answer business-wide
 * (TR-COA-03) — kept in step with `PER_OWNER_ROLES` in the service. */
const PER_OWNER_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'OWNER_CAPITAL',
  'OWNER_DRAWINGS',
]);

/**
 * @param bound  role → account. Anything absent is UNBOUND, and behaves
 *               exactly as an unbound role does in production.
 * @param perOwner  `${role}:${founderId}` → account, for `resolveForOwner`.
 */
export function fakeAccountResolver(
  bound: Partial<Record<AccountRole, Account>> = {},
  perOwner: Record<string, Account> = {},
): FakeAccountResolver {
  const roles = new Map<AccountRole, Account>(
    Object.entries(bound).filter(([, account]) => account !== undefined) as [
      AccountRole,
      Account,
    ][],
  );

  const resolveOne = async (role: AccountRole): Promise<Account> => {
    const account = roles.get(role);
    if (!account) throw new AccountRoleNotBoundError([role]);
    return account;
  };

  const resolver: FakeAccountResolver = {
    resolve: vi.fn(resolveOne),

    tryResolve: vi.fn(async (role: AccountRole): Promise<Account | null> => {
      // Per-owner roles still throw: `tryResolve` softens "no account
      // carries this role", never "you asked for a per-owner role without
      // naming the owner".
      if (PER_OWNER_ROLES.has(role)) return resolveOne(role);
      return roles.get(role) ?? null;
    }),

    resolveForOwner: vi.fn(async (role: AccountRole, founderId: string): Promise<Account> => {
      const account = perOwner[`${role}:${founderId}`];
      if (!account) throw new AccountRoleNotBoundError([role], founderId);
      return account;
    }),

    resolveMany: vi.fn(async (requested: AccountRole[]): Promise<Map<AccountRole, Account>> => {
      const unique = [...new Set(requested)];
      const found = new Map<AccountRole, Account>();
      const missing: AccountRole[] = [];
      for (const role of unique) {
        const account = roles.get(role);
        if (account) found.set(role, account);
        else missing.push(role);
      }
      // Every missing role at once — the real resolver's own documented
      // reason for existing, and the behaviour a caller's error copy is
      // written against.
      if (missing.length > 0) throw new AccountRoleNotBoundError(missing);
      return found;
    }),

    verifyRolesBound: vi.fn(async (requested: AccountRole[]) => {
      const missing = [...new Set(requested)].filter((role) => !roles.has(role));
      return {
        ok: missing.length === 0,
        missing,
        bound: [...roles.entries()].map(([role, account]) => ({
          role,
          code: account.code,
          name: account.name,
        })),
      };
    }),

    bind(role: AccountRole, account: Account) {
      roles.set(role, account);
    },
    unbind(role: AccountRole) {
      roles.delete(role);
    },
  };

  return resolver;
}
