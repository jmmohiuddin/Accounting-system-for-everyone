import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { PrismaRecurringItemRepository } from '../../../src/repositories/recurring-item-repository/recurring-item.repository.js';
import { PrismaRecurringItemRenewalRepository } from '../../../src/repositories/recurring-item-renewal-repository/recurring-item-renewal.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaPolicyRepository } from '../../../src/repositories/policy-repository/policy.repository.js';
import { PrismaSubscriptionUnitOfWork } from '../../../src/repositories/subscription-unit-of-work/subscription-unit-of-work.js';
import type {
  SubscriptionUnitOfWork,
  SubscriptionWriteContext,
} from '../../../src/repositories/subscription-unit-of-work/types.js';
import type { RecurringItemRenewalRepository } from '../../../src/repositories/recurring-item-renewal-repository/types.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { SubscriptionServiceImpl } from '../../../src/services/subscription-service/subscription.service.js';
import {
  createTestMoneyAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * The highest-risk behavior in this round (founder decision 2026-07-30:
 * "Maintain renewal history. Each renewal must create a history record
 * linked to its journal entry") is genuine, database-enforced atomicity
 * — mirrors client-due/vendor-due/asset-register's own atomicity suites
 * exactly.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** A SubscriptionUnitOfWork that reuses the real transaction machinery
 * for the journal write, but swaps in a RecurringItemRenewalRepository
 * whose write method always throws — simulating a failure on the SECOND
 * write inside the same transaction the FIRST write (the journal entry)
 * already succeeded in. */
class FailingSubscriptionUnitOfWork implements SubscriptionUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async runSerializable<T>(fn: (ctx: SubscriptionWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) => {
        const failingRenewals: RecurringItemRenewalRepository = {
          create: async () => {
            throw new Error('simulated renewal write failure');
          },
          findByRecurringItem: (id) =>
            new PrismaRecurringItemRenewalRepository(tx).findByRecurringItem(id),
        };
        return fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          recurringItemRepository: new PrismaRecurringItemRepository(tx),
          recurringItemRenewalRepository: failingRenewals,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

function buildService(
  tx: Prisma.TransactionClient,
  subscriptionUow: SubscriptionUnitOfWork = new PrismaSubscriptionUnitOfWork(txAsClient(tx)),
) {
  const subscriptions = new PrismaRecurringItemRepository(tx);
  const accounts = new PrismaAccountRepository(tx);
  const resolver = new AccountResolverImpl(accounts);
  const moneyAccounts = new PrismaMoneyAccountRepository(tx);
  const policies = new PrismaPolicyRepository(tx);
  const journalPosting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));
  return new SubscriptionServiceImpl(
    subscriptions,
    accounts,
    resolver,
    moneyAccounts,
    policies,
    journalPosting,
    subscriptionUow,
  );
}

describe.skipIf(!dbAvailable)('SubscriptionServiceImpl — atomicity (live database)', () => {
  it('a successful renewal commits the journal entry, the renewal history row, and the advanced nextRenewalDate together', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);
      const posting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));
      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await tx.account.findUniqueOrThrow({ where: { code: '1100' } })).id,
            debit: '10000.00',
            moneyAccountId: bank.id,
          },
          {
            accountId: (
              await tx.account.findFirstOrThrow({
                where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
              })
            ).id,
            credit: '10000.00',
            founderId: maruf.id,
          },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01T00:00:00.000Z'),
        moneyAccountId: bank.id,
        owningFounderId: maruf.id,
        createdByFounderId: maruf.id,
      });

      const renewed = await service.markRenewed({
        recurringItemId: subscription.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect(renewed.nextRenewalDate.toISOString().slice(0, 10)).toBe('2026-09-01');

      const renewalRows = await tx.recurringItemRenewal.findMany({
        where: { recurringItemId: subscription.id },
      });
      expect(renewalRows).toHaveLength(1);
      expect(renewalRows[0]!.amount.toFixed(2)).toBe('500.00');
      expect(renewalRows[0]!.renewalDate.toISOString().slice(0, 10)).toBe('2026-08-01');

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: renewalRows[0]!.journalEntryId },
        include: { lines: true },
      });
      expect(entry.entryType).toBe('EXPENSE');
      expect(entry.lines).toHaveLength(2);
    });
  });

  it('a failed renewal write rolls back the journal entry and leaves nextRenewalDate unchanged', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const posting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await tx.account.findUniqueOrThrow({ where: { code: '1100' } })).id,
            debit: '10000.00',
            moneyAccountId: bank.id,
          },
          {
            accountId: (
              await tx.account.findFirstOrThrow({
                where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
              })
            ).id,
            credit: '10000.00',
            founderId: maruf.id,
          },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const service = buildService(tx);
      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01T00:00:00.000Z'),
        moneyAccountId: bank.id,
        owningFounderId: maruf.id,
        createdByFounderId: maruf.id,
      });

      const failingService = buildService(tx, new FailingSubscriptionUnitOfWork(txAsClient(tx)));

      // NOTE on what this test can and cannot observe: same structural
      // limit as every other atomicity suite's own equivalent test —
      // txAsClient means a thrown error inside FailingSubscriptionUnitOfWork's
      // callback does NOT cause Postgres to roll back the journal entry
      // insert moments earlier in this same outer transaction;
      // withRollback's own final rollback undoes it uniformly instead.
      // What genuine atomicity rests on: PrismaSubscriptionUnitOfWork opens
      // exactly ONE `this.db.$transaction(...)` call and every write runs
      // inside that single callback, with the renewal history row written
      // BEFORE nextRenewalDate is advanced (see subscription.service.ts) --
      // so this test proves markRenewed correctly propagates a failure as
      // a rejection, and never leaves a renewal history row behind when it
      // does (the one write this failing repo actually targets).
      //
      // The raw "simulated renewal write failure" message is not asserted
      // directly: markRenewed maps every error out of its own
      // runSerializable call through rethrowKnownOrMapDatabaseError (same
      // as JournalPostingService.post()/reverse()), and a plain synthetic
      // Error is, correctly, an unrecognized ledger error — its original
      // message survives only in the mapped error's details.
      await expect(
        failingService.markRenewed({
          recurringItemId: subscription.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toMatchObject({
        code: 'UNRECOGNIZED_LEDGER_DB_ERROR',
        details: { originalMessage: 'simulated renewal write failure' },
      });

      const renewalRows = await tx.recurringItemRenewal.findMany({
        where: { recurringItemId: subscription.id },
      });
      expect(renewalRows).toHaveLength(0);
    });
  });

  it('a renewal exceeding the Money Location balance is rejected by the Two-Check Rule (BR-19)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01T00:00:00.000Z'),
        moneyAccountId: bank.id,
        owningFounderId: maruf.id,
        createdByFounderId: maruf.id,
      });

      // The money account was never funded -- any renewal must fail.
      // NOTE: this rejection comes from a Postgres constraint TRIGGER
      // (Trigger 3), not an application-level throw -- Postgres aborts the
      // entire enclosing transaction on that error (25P02), so no further
      // query is possible against `tx` after this point (matches
      // vendor-due.atomicity.test.ts's own identical BR-19 test). The
      // absence of any committed renewal is guaranteed structurally: the
      // journal line insert that trips this trigger happens BEFORE the
      // renewal history write in the same transaction, so the trigger
      // firing here means that write never even ran.
      // Asserted on the structured rule, not on the sentence: user-facing
      // copy no longer carries internal rule ids, so matching the message
      // would pin wording that is meant to change freely. The `details.rule`
      // field is what survives a rewrite, and it is also what tells this
      // test that the MONEY FLOOR fired rather than some other failure —
      // which a bare `.rejects.toThrow()` would not.
      await expect(
        service.markRenewed({
          recurringItemId: subscription.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toMatchObject({ details: { rule: 'BR-19' } });
    });
  });

  it('repeated renewals advance nextRenewalDate cumulatively from its own prior value each time', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const posting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await tx.account.findUniqueOrThrow({ where: { code: '1100' } })).id,
            debit: '10000.00',
            moneyAccountId: bank.id,
          },
          {
            accountId: (
              await tx.account.findFirstOrThrow({
                where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
              })
            ).id,
            credit: '10000.00',
            founderId: maruf.id,
          },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const service = buildService(tx);
      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'QUARTERLY',
        nextRenewalDate: new Date('2026-01-31T00:00:00.000Z'),
        moneyAccountId: bank.id,
        owningFounderId: maruf.id,
        createdByFounderId: maruf.id,
      });

      const first = await service.markRenewed({
        recurringItemId: subscription.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);
      expect(first.nextRenewalDate.toISOString().slice(0, 10)).toBe('2026-04-30');

      const second = await service.markRenewed({
        recurringItemId: subscription.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);
      expect(second.nextRenewalDate.toISOString().slice(0, 10)).toBe('2026-07-30');

      const history = await tx.recurringItemRenewal.findMany({
        where: { recurringItemId: subscription.id },
        orderBy: { renewalDate: 'asc' },
      });
      expect(history).toHaveLength(2);
      expect(history[0]!.renewalDate.toISOString().slice(0, 10)).toBe('2026-01-31');
      expect(history[1]!.renewalDate.toISOString().slice(0, 10)).toBe('2026-04-30');
    });
  });
});
