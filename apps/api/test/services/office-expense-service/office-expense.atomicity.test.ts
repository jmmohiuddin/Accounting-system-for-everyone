import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { PrismaOfficeExpenseRepository } from '../../../src/repositories/office-expense-repository/office-expense.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaOfficeExpenseUnitOfWork } from '../../../src/repositories/office-expense-unit-of-work/office-expense-unit-of-work.js';
import type {
  OfficeExpenseUnitOfWork,
  OfficeExpenseWriteContext,
} from '../../../src/repositories/office-expense-unit-of-work/types.js';
import type { OfficeExpenseRepository } from '../../../src/repositories/office-expense-repository/types.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { OfficeExpenseServiceImpl } from '../../../src/services/office-expense-service/office-expense.service.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';

/**
 * The highest-risk behavior in this round (founder decision 2026-08-09:
 * "It must use the existing Journal/Transaction Engine for the actual
 * financial posting") is genuine, database-enforced atomicity between the
 * register row and its journal entry — mirrors Client Due/Vendor Due/Asset
 * Register/Subscriptions' own atomicity suites exactly.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** An OfficeExpenseUnitOfWork that reuses the real transaction machinery
 * for the journal write, but swaps in an OfficeExpenseRepository that
 * always throws — simulating a failure on the SECOND write inside the
 * same transaction the FIRST write (the journal entry) already succeeded
 * in. */
class FailingOfficeExpenseUnitOfWork implements OfficeExpenseUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async runSerializable<T>(fn: (ctx: OfficeExpenseWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          officeExpenseRepository: {
            async create(): Promise<never> {
              throw new Error('simulated office expense write failure');
            },
            async findMany() {
              return [];
            },
            async findById() {
              return null;
            },
            async archive() {
              /* unreachable in this test's flow */
            },
          } satisfies OfficeExpenseRepository,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

describe.skipIf(!dbAvailable)('OfficeExpenseServiceImpl — atomicity (live database)', () => {
  it('a successful entry leaves both the journal entry and the register row committed, posted to 6900 Office Expenses', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const officeExpenses = new PrismaOfficeExpenseRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const officeExpenseUow = new PrismaOfficeExpenseUnitOfWork(txAsClient(tx));

      const service = new OfficeExpenseServiceImpl(
        officeExpenses,
        resolver,
        moneyAccounts,
        journalPosting,
        officeExpenseUow,
      );

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '10000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '10000.00' },
        ],
      });

      const officeExpense = await service.createOfficeExpense({
        category: 'Internet',
        description: 'Monthly office internet',
        amount: '1500.00',
        moneyAccountId: bank.id,
        responsiblePerson: 'Maruf',
        createdByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: officeExpense.journalEntryId },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      expect(entry!.entryType).toBe('EXPENSE');
      expect(entry!.lines).toHaveLength(2);

      const officeExpensesAccount = await getSeededAccount(tx, '6900');
      const expenseLine = entry!.lines.find((l) => l.accountId === officeExpensesAccount.id);
      expect(expenseLine?.debit.toFixed(2)).toBe('1500.00');

      const persisted = await tx.officeExpense.findUnique({ where: { id: officeExpense.id } });
      expect(persisted).not.toBeNull();
      expect(persisted!.journalEntryId).toBe(entry!.id);
      expect(persisted!.category).toBe('Internet');
    });
  });

  it('a failed register write rolls back the journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const officeExpenses = new PrismaOfficeExpenseRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const failingUow = new FailingOfficeExpenseUnitOfWork(txAsClient(tx));

      const service = new OfficeExpenseServiceImpl(
        officeExpenses,
        resolver,
        moneyAccounts,
        journalPosting,
        failingUow,
      );

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '10000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '10000.00' },
        ],
      });

      // Same structural limit as every other atomicity suite's own
      // equivalent test — see client-due.atomicity.test.ts's own note. The
      // raw "simulated..." message is not asserted directly:
      // createOfficeExpense maps every error out of its own
      // runSerializable call through rethrowKnownOrMapDatabaseError (same
      // as Subscriptions' markRenewed), and a plain synthetic Error is,
      // correctly, an unrecognized ledger error — its original message
      // survives only in the mapped error's details (see
      // subscription.atomicity.test.ts's identical precedent).
      await expect(
        service.createOfficeExpense({
          category: 'Internet',
          amount: '1500.00',
          moneyAccountId: bank.id,
          responsiblePerson: 'Maruf',
          createdByFounderId: maruf.id,
        }),
      ).rejects.toMatchObject({
        code: 'UNRECOGNIZED_LEDGER_DB_ERROR',
        details: { originalMessage: 'simulated office expense write failure' },
      });

      // Scoped by the test's own freshly-created money account, never by
      // category -- "Internet" is a plain, realistic category string a
      // real founder could also enter against the real database, so
      // filtering by it alone would collide with genuine live data.
      const count = await tx.officeExpense.count({ where: { moneyAccountId: bank.id } });
      expect(count).toBe(0);
    });
  });

  it('rejects an amount that would take the Money Account negative (Two-Check Rule / BR-19) as a typed 422, not a raw 500', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx); // starts at 0.00

      const officeExpenses = new PrismaOfficeExpenseRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const officeExpenseUow = new PrismaOfficeExpenseUnitOfWork(txAsClient(tx));

      const service = new OfficeExpenseServiceImpl(
        officeExpenses,
        resolver,
        moneyAccounts,
        journalPosting,
        officeExpenseUow,
      );

      await expect(
        service.createOfficeExpense({
          category: 'Internet',
          amount: '500.00',
          moneyAccountId: bank.id,
          responsiblePerson: 'Maruf',
          createdByFounderId: maruf.id,
        }),
      ).rejects.toMatchObject({ statusCode: 422, code: 'INTEGRITY_RULE_VIOLATION' });
    });
  });
});
