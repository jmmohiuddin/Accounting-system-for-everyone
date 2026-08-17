import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { ChartOfAccountsServiceImpl } from '../../../src/services/chart-of-accounts-service/chart-of-accounts.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaFounderRepository } from '../../../src/repositories/founder-repository/founder.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Chart of Accounts CRUD (FR-10…FR-14), closing audit finding AUD-26 — the
 * chart was read-only and fixed at seed time, so *"a business cannot add an
 * account."*
 *
 * The tests that matter here are the REFUSALS. Creating an account is easy
 * to get right; the three ways archiving can quietly corrupt the system are
 * not, and each has its own case below.
 */
function build(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  return new ChartOfAccountsServiceImpl(
    accounts,
    new BalanceEngineImpl(
      accounts,
      new PrismaMoneyAccountRepository(tx),
      new PrismaFounderRepository(tx),
      new PrismaJournalLineRepository(tx),
    ),
  );
}

describe.runIf(dbAvailable)('ChartOfAccountsService — CRUD (live database)', () => {
  describe('create', () => {
    it('creates an account and defaults its statement placement by type (FR-14)', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const created = await svc.create({ name: 'Software Subscriptions', type: 'EXPENSE' });

        expect(created.name).toBe('Software Subscriptions');
        expect(created.type).toBe('EXPENSE');
        // An expense is presumed operating and cash-affecting until told
        // otherwise.
        expect(created.incomeStatementClass).toBe('OPERATING');
        expect(created.cashFlowClass).toBe('OPERATING');
        // No role: a user-created category is never something the ENGINE
        // resolves for itself.
        expect(created.systemRole).toBeNull();
        expect(created.isSystem).toBe(false);
      });
    });

    it("assigns the next free code in the type's block when none is given (FR-10)", async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const created = await svc.create({ name: 'Consulting Sub-revenue', type: 'REVENUE' });
        // 4xxx is the revenue block. The user never had to know that.
        expect(Number(created.code)).toBeGreaterThanOrEqual(4000);
        expect(Number(created.code)).toBeLessThanOrEqual(4999);

        const second = await svc.create({ name: 'Another Revenue', type: 'REVENUE' });
        expect(second.code).not.toBe(created.code);
      });
    });

    it('presumes a liability is CURRENT — the conservative reading', async () => {
      await withRollback(async (tx) => {
        const created = await build(tx).create({ name: 'Supplier Advances', type: 'LIABILITY' });
        // Guessing long-term would understate current liabilities and
        // overstate the current ratio, which flatters the business.
        expect(created.liquidityClass).toBe('CURRENT');
      });
    });

    it('rejects a duplicate code', async () => {
      await withRollback(async (tx) => {
        await expect(
          build(tx).create({ code: '1100', name: 'Second Bank', type: 'ASSET' }),
        ).rejects.toMatchObject({ statusCode: 409 });
      });
    });

    it('rejects a subaccount whose parent is a different type (FR-11)', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const bank = await getSeededAccount(tx, '1100'); // ASSET
        await expect(
          svc.create({ name: 'Mismatched', type: 'LIABILITY', parentAccountId: bank.id }),
        ).rejects.toMatchObject({ statusCode: 400 });
      });
    });

    it('rejects a contra account that names no companion (FR-13)', async () => {
      await withRollback(async (tx) => {
        await expect(
          build(tx).create({ name: 'Dangling Contra', type: 'ASSET', isContra: true }),
        ).rejects.toMatchObject({ statusCode: 400 });
      });
    });

    it('creates a valid contra account with its companion declared (AC-030)', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const fixedAssets = await getSeededAccount(tx, '1500');
        const accum = await svc.create({
          name: 'Accumulated Depreciation',
          type: 'ASSET',
          isContra: true,
          contraOfAccountId: fixedAssets.id,
          liquidityClass: 'NON_CURRENT',
        });
        expect(accum.isContra).toBe(true);
        expect(accum.contraOfAccountId).toBe(fixedAssets.id);
      });
    });
  });

  describe('update', () => {
    it('renames and renumbers a SYSTEM account, and the role survives (TR-COA-01)', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const ar = await getSeededAccount(tx, '1200'); // ACCOUNTS_RECEIVABLE

        const updated = await svc.update(ar.id, { code: '9401', name: 'Trade Debtors' });

        expect(updated.code).toBe('9401');
        expect(updated.name).toBe('Trade Debtors');
        // The binding is untouched — which is the entire payoff of resolving
        // accounts by role. Refusing to rename a system account would
        // reintroduce exactly the coupling the roles removed.
        expect(updated.systemRole).toBe('ACCOUNTS_RECEIVABLE');
      });
    });

    it('rejects a parent cycle', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const parent = await svc.create({ name: 'Parent Expense', type: 'EXPENSE' });
        const child = await svc.create({
          name: 'Child Expense',
          type: 'EXPENSE',
          parentAccountId: parent.id,
        });
        // Making the parent a child of its own child closes a loop, and a
        // rollup over a cycle never terminates.
        await expect(svc.update(parent.id, { parentAccountId: child.id })).rejects.toMatchObject({
          statusCode: 400,
        });
      });
    });

    it('rejects an account being its own parent', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const a = await svc.create({ name: 'Self Parent', type: 'EXPENSE' });
        await expect(svc.update(a.id, { parentAccountId: a.id })).rejects.toMatchObject({
          statusCode: 400,
        });
      });
    });
  });

  describe('archive — the three refusals that protect the ledger', () => {
    it('archives a clean, roleless, childless, zero-balance account', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const created = await svc.create({ name: 'Short-lived Category', type: 'EXPENSE' });
        const archived = await svc.archive(created.id);
        expect(archived.archivedAt).not.toBeNull();
      });
    });

    it('REFUSES to archive a role-bound account, because that would break the engine', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const ar = await getSeededAccount(tx, '1200');
        // `resolveAccount` excludes archived accounts, so archiving this
        // would not hide it — it would break every AR posting path, and the
        // failure would surface later, elsewhere, as "role not bound".
        await expect(svc.archive(ar.id)).rejects.toMatchObject({ statusCode: 409 });
      });
    });

    it('REFUSES to archive an account carrying a balance, and NAMES the balance (FR-12)', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const f = await getSeededFounders(tx);
        const money = await createTestMoneyAccount(tx);
        const bankGl = await getSeededAccount(tx, '1100');

        const category = await svc.create({ name: 'Category With A Balance', type: 'EXPENSE' });

        const entry = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: f.all[0]!.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bankGl.id,
          debit: '250.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: category.id,
          credit: '250.00',
        });

        // Clearing the balance is the user's next step, so the message has
        // to hand them the number they need to clear (GAC-08).
        await expect(svc.archive(category.id)).rejects.toMatchObject({
          statusCode: 409,
          details: { balance: '-250.00' },
        });
      });
    });

    it('REFUSES to archive a parent with active subaccounts, which would orphan them', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const parent = await svc.create({ name: 'Facilities', type: 'EXPENSE' });
        await svc.create({
          name: 'Facilities — Rent',
          type: 'EXPENSE',
          parentAccountId: parent.id,
        });

        await expect(svc.archive(parent.id)).rejects.toMatchObject({ statusCode: 409 });
      });
    });

    it('archiving is a soft delete and is reversible (AC-065)', async () => {
      await withRollback(async (tx) => {
        const svc = build(tx);
        const created = await svc.create({ name: 'Temporarily Retired', type: 'EXPENSE' });
        await svc.archive(created.id);
        const restored = await svc.unarchive(created.id);
        expect(restored.archivedAt).toBeNull();
      });
    });
  });
});
