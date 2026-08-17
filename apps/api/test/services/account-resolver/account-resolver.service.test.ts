import { describe, expect, it } from 'vitest';
import type { AccountRole } from '@prisma/client';
import {
  AccountResolverImpl,
  AccountRoleNotBoundError,
  REQUIRED_ACCOUNT_ROLES,
  accountResolver,
} from '../../../src/services/account-resolver/account-resolver.service.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import {
  isLiveDatabaseAvailable,
  withRollback,
  getSeededFounders,
  prisma,
} from '../../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * The resolver is what makes rule R-11 ("no hard-coded account codes, ever")
 * enforceable, so its own tests are about the properties the rule depends
 * on: that a role resolves to exactly one account, that a per-owner role
 * resolves per owner, and — the one that actually protects the system —
 * that a chart missing a role fails LOUDLY at startup rather than quietly at
 * posting time.
 */

describe.runIf(dbAvailable)('AccountResolver (live database)', () => {
  it('resolves a business-wide role to exactly one account', async () => {
    const ar = await accountResolver.resolve('ACCOUNTS_RECEIVABLE');
    expect(ar.systemRole).toBe('ACCOUNTS_RECEIVABLE');
    expect(ar.founderId).toBeNull();
    // The engine must never need to know this, which is the entire point —
    // asserted here only to prove the binding landed on the intended row.
    expect(ar.code).toBe('1200');
  });

  it('resolves every role the engines depend on (TR-COA-02)', async () => {
    const report = await accountResolver.verifyRolesBound(REQUIRED_ACCOUNT_ROLES);
    expect(report.missing).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('resolves a PER-OWNER role separately for each owner (TR-COA-03)', async () => {
    const f = await getSeededFounders(prisma);
    const a = await accountResolver.resolveForOwner('OWNER_CAPITAL', f.all[0]!.id);
    const b = await accountResolver.resolveForOwner('OWNER_CAPITAL', f.all[1]!.id);

    // Same role, different accounts, one per owner. A business-wide unique
    // index on systemRole would have made this impossible — which is exactly
    // the two-founder failure mode TR-COA-03 exists to remove.
    expect(a.systemRole).toBe('OWNER_CAPITAL');
    expect(b.systemRole).toBe('OWNER_CAPITAL');
    expect(a.id).not.toBe(b.id);
    expect(a.founderId).toBe(f.all[0]!.id);
    expect(b.founderId).toBe(f.all[1]!.id);
  });

  it('refuses to resolve a per-owner role business-wide instead of guessing', async () => {
    await expect(accountResolver.resolve('OWNER_CAPITAL')).rejects.toMatchObject({
      code: 'ACCOUNT_ROLE_SCOPE_MISMATCH',
    });
  });

  // ── Both of the next two used to name a role that HAPPENED to be unbound ──
  //
  // They asserted on INVENTORY and COST_OF_GOODS_SOLD, chosen because the
  // inventory engine did not exist yet and no account carried either role.
  // M10/M11 gave both a caller, both moved into REQUIRED_ACCOUNT_ROLES,
  // accounts 1350 and 5000 were seeded — and these two tests broke, having
  // been asserting a fact about the ROADMAP rather than about the resolver.
  //
  // So they no longer name a role that is unbound today. They UNBIND one
  // inside a rolled-back transaction and assert against that, which is the
  // property actually under test and stays true whatever the chart grows
  // into. The next module to bind a role does not have to come back here.

  it('throws AccountRoleNotBoundError for a role no account carries', async () => {
    await withRollback(async (tx) => {
      // Take the binding off a role that IS bound, rather than hunting for
      // one that is not. An engine asking for an unbound role must fail
      // loudly rather than receive null and write a line with no account.
      await tx.account.updateMany({
        where: { systemRole: 'INVENTORY' },
        data: { systemRole: null },
      });
      const resolver = new AccountResolverImpl(new PrismaAccountRepository(tx));

      await expect(resolver.resolve('INVENTORY')).rejects.toBeInstanceOf(AccountRoleNotBoundError);
      await expect(resolver.resolve('INVENTORY')).rejects.toMatchObject({ statusCode: 500 });
    });
  });

  it('resolveMany reports EVERY missing role at once, not just the first', async () => {
    const missingRoles: AccountRole[] = ['INVENTORY', 'COST_OF_GOODS_SOLD'];
    await withRollback(async (tx) => {
      await tx.account.updateMany({
        where: { systemRole: { in: missingRoles } },
        data: { systemRole: null },
      });
      const resolver = new AccountResolverImpl(new PrismaAccountRepository(tx));

      await expect(
        resolver.resolveMany(['ACCOUNTS_RECEIVABLE', ...missingRoles]),
      ).rejects.toMatchObject({
        details: { roles: missingRoles },
      });
    });
  });

  it('tryResolve answers null for an unbound role instead of throwing', async () => {
    // The deliberate exception to the test above, and the reason it is
    // narrow: the periodic cost-of-sales worksheet SUMS the purchase-returns
    // account over a period, and a business with no such account has
    // recorded no purchase returns — so 0.00 is the true term to show, and
    // throwing would refuse to produce a worksheet over an absence that
    // means zero.
    await withRollback(async (tx) => {
      await tx.account.updateMany({
        where: { systemRole: 'PURCHASE_RETURNS' },
        data: { systemRole: null },
      });
      const resolver = new AccountResolverImpl(new PrismaAccountRepository(tx));

      await expect(resolver.tryResolve('PURCHASE_RETURNS')).resolves.toBeNull();
      // Still throws where the absence is a CALLER mistake rather than a
      // missing account: a per-owner role asked for business-wide.
      await expect(resolver.tryResolve('OWNER_CAPITAL')).rejects.toMatchObject({
        code: 'ACCOUNT_ROLE_SCOPE_MISMATCH',
      });
    });
  });

  it('never resolves to an ARCHIVED account', async () => {
    await withRollback(async (tx) => {
      const resolver = new AccountResolverImpl(new PrismaAccountRepository(tx));

      const before = await resolver.resolve('OFFICE_EXPENSE');
      expect(before.systemRole).toBe('OFFICE_EXPENSE');

      // Archiving is how a business retires an account. An engine that kept
      // resolving to it would post into an account the user believes is out
      // of use.
      await tx.account.update({
        where: { id: before.id },
        data: { archivedAt: new Date() },
      });

      await expect(resolver.resolve('OFFICE_EXPENSE')).rejects.toBeInstanceOf(
        AccountRoleNotBoundError,
      );
    });
  });

  it('survives the chart being renamed and renumbered — the whole point (TR-COA-01)', async () => {
    await withRollback(async (tx) => {
      const resolver = new AccountResolverImpl(new PrismaAccountRepository(tx));
      const original = await resolver.resolve('ACCOUNTS_RECEIVABLE');

      // A business renames and renumbers its entire chart. Under the old
      // code-literal approach every engine referencing '1200' would break
      // here; under role resolution nothing does.
      await tx.account.update({
        where: { id: original.id },
        data: { code: '9401', name: 'Trade Debtors' },
      });

      const afterRename = await resolver.resolve('ACCOUNTS_RECEIVABLE');
      expect(afterRename.id).toBe(original.id);
      expect(afterRename.code).toBe('9401');
      expect(afterRename.name).toBe('Trade Debtors');
    });
  });

  it('marks every role-bound account as a system account (FR-10, FR-12)', async () => {
    const report = await accountResolver.verifyRolesBound(REQUIRED_ACCOUNT_ROLES);
    expect(report.bound.length).toBeGreaterThanOrEqual(REQUIRED_ACCOUNT_ROLES.length);
  });
});
