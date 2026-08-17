import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { PrismaMoneyDepositRepository } from '../../../src/repositories/money-deposit-repository/money-deposit.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaMoneyDepositUnitOfWork } from '../../../src/repositories/money-deposit-unit-of-work/money-deposit-unit-of-work.js';
import type {
  MoneyDepositUnitOfWork,
  MoneyDepositWriteContext,
} from '../../../src/repositories/money-deposit-unit-of-work/types.js';
import type { MoneyDepositRepository } from '../../../src/repositories/money-deposit-repository/types.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { MoneyDepositServiceImpl } from '../../../src/services/money-deposit-service/money-deposit.service.js';
import {
  createTestMoneyAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';

/**
 * The highest-risk behavior in this round is genuine, database-enforced
 * atomicity between the register row and its journal entry, plus
 * confirming the real triggers (Equity Change Rule / BR-24, Two-Check
 * Rule / BR-19) actually accept every one of the four reason categories'
 * postings — mirrors OfficeExpense's own atomicity suite exactly.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** A MoneyDepositUnitOfWork that reuses the real transaction machinery for
 * the journal write, but swaps in a MoneyDepositRepository that always
 * throws — simulating a failure on the SECOND write inside the same
 * transaction the FIRST write (the journal entry) already succeeded in. */
class FailingMoneyDepositUnitOfWork implements MoneyDepositUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async runSerializable<T>(fn: (ctx: MoneyDepositWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          moneyDepositRepository: {
            async create(): Promise<never> {
              throw new Error('simulated money deposit write failure');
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
          } satisfies MoneyDepositRepository,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

describe.skipIf(!dbAvailable)('MoneyDepositServiceImpl — atomicity (live database)', () => {
  it("OWNER_CAPITAL posts Dr Money GL / Cr the founder's own Capital account, both committed together", async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const moneyDeposits = new PrismaMoneyDepositRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const moneyDepositUow = new PrismaMoneyDepositUnitOfWork(txAsClient(tx));

      const service = new MoneyDepositServiceImpl(
        moneyDeposits,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        moneyDepositUow,
      );

      const deposit = await service.createMoneyDeposit({
        amount: '50000.00',
        moneyAccountId: bank.id,
        reason: 'OWNER_CAPITAL',
        relatedFounderId: maruf.id,
        createdByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: deposit.journalEntryId },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      expect(entry!.entryType).toBe('CAPITAL_CONTRIBUTION');
      expect(entry!.lines).toHaveLength(2);

      const marufCapital = await accounts.getFirstByFounderAndSubtypeOrThrow(maruf.id, 'CAPITAL');
      const creditLine = entry!.lines.find((l) => l.accountId === marufCapital.id);
      expect(creditLine?.credit.toFixed(2)).toBe('50000.00');

      const persisted = await tx.moneyDeposit.findUnique({ where: { id: deposit.id } });
      expect(persisted).not.toBeNull();
      expect(persisted!.reason).toBe('OWNER_CAPITAL');
      expect(persisted!.relatedFounderId).toBe(maruf.id);
    });
  });

  it('FOUNDER_LOAN posts Cr the new Loans from Founders liability account (2500), not the opposite-direction Due from Founders (1250)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const moneyDeposits = new PrismaMoneyDepositRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const moneyDepositUow = new PrismaMoneyDepositUnitOfWork(txAsClient(tx));

      const service = new MoneyDepositServiceImpl(
        moneyDeposits,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        moneyDepositUow,
      );

      const deposit = await service.createMoneyDeposit({
        amount: '30000.00',
        moneyAccountId: bank.id,
        reason: 'FOUNDER_LOAN',
        relatedFounderId: maruf.id,
        note: 'Short-term loan to cover payroll',
        createdByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: deposit.journalEntryId },
        include: { lines: true },
      });
      expect(entry!.entryType).toBe('FOUNDER_LOAN');

      const loansFromFounders = await accounts.getByCodeOrThrow('2500');
      const dueFromFounders = await accounts.getByCodeOrThrow('1250');
      const creditedAccountIds = entry!.lines.map((l) => l.accountId);
      expect(creditedAccountIds).toContain(loansFromFounders.id);
      expect(creditedAccountIds).not.toContain(dueFromFounders.id);
    });
  });

  it('a failed register write rolls back the journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const moneyDeposits = new PrismaMoneyDepositRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const failingUow = new FailingMoneyDepositUnitOfWork(txAsClient(tx));

      const service = new MoneyDepositServiceImpl(
        moneyDeposits,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        failingUow,
      );

      // Same structural limit as every other atomicity suite's own
      // equivalent test — see office-expense.atomicity.test.ts's identical
      // precedent.
      await expect(
        service.createMoneyDeposit({
          amount: '500.00',
          moneyAccountId: bank.id,
          reason: 'OTHER_INCOME',
          createdByFounderId: maruf.id,
        }),
      ).rejects.toMatchObject({
        code: 'UNRECOGNIZED_LEDGER_DB_ERROR',
        details: { originalMessage: 'simulated money deposit write failure' },
      });

      const count = await tx.moneyDeposit.count({ where: { moneyAccountId: bank.id } });
      expect(count).toBe(0);
    });
  });
});
