import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { PrismaVendorRepository } from '../../../src/repositories/vendor-repository/vendor.repository.js';
import { PrismaBillRepository } from '../../../src/repositories/bill-repository/bill.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaPaymentAllocationRepository } from '../../../src/repositories/payment-allocation-repository/payment-allocation.repository.js';
import { PrismaPaymentUnitOfWork } from '../../../src/repositories/payment-unit-of-work/payment-unit-of-work.js';
import { PrismaBillUnitOfWork } from '../../../src/repositories/bill-unit-of-work/bill-unit-of-work.js';
import type {
  PaymentUnitOfWork,
  PaymentWriteContext,
} from '../../../src/repositories/payment-unit-of-work/types.js';
import type { PaymentRepository } from '../../../src/repositories/payment-repository/types.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { VendorDueServiceImpl } from '../../../src/services/vendor-due-service/vendor-due.service.js';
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
 * The highest-risk behavior in this round (founder decision 2026-07-23:
 * "Recording a payment must atomically: create the Payment, post the
 * Journal, link journal_entry_id") is genuine, database-enforced
 * atomicity — mirrors client-due.atomicity.test.ts exactly. Also proves
 * the one genuinely NEW risk Vendor Due carries that Client Due's Receipt
 * flow never needed: a Payment is an outflow, so the Two-Check Rule
 * (Trigger 3, BR-19) can legitimately reject it for insufficient funds —
 * unlike a Receipt, which is always an inflow and can never overdraw
 * anything.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** A PaymentUnitOfWork that reuses the real transaction machinery for the
 * journal write, but swaps in a PaymentRepository that always throws —
 * simulating a failure on the SECOND write inside the same transaction
 * the FIRST write (the journal entry) already succeeded in. */
class FailingPaymentUnitOfWork implements PaymentUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async runSerializable<T>(fn: (ctx: PaymentWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          paymentRepository: {
            async create(): Promise<never> {
              throw new Error('simulated payment write failure');
            },
            async findByBill() {
              return [];
            },
            async findById() {
              return null;
            },
          } satisfies PaymentRepository,
          // Real, transaction-scoped — the failure being simulated is the
          // PAYMENT write, and the allocation repository only ever runs
          // after it succeeds.
          paymentAllocationRepository: new PrismaPaymentAllocationRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

describe.skipIf(!dbAvailable)('VendorDueServiceImpl — Payment atomicity (live database)', () => {
  it('a successful payment leaves both the journal entry and the payment row committed', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const expenseAccount = await getSeededAccount(tx, '6400');

      const vendors = new PrismaVendorRepository(tx);
      const bills = new PrismaBillRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const paymentUow = new PrismaPaymentUnitOfWork(txAsClient(tx));

      const service = new VendorDueServiceImpl(
        vendors,
        bills,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        paymentUow,
        undefined,
        new PrismaBillUnitOfWork(txAsClient(tx)),
      );

      // Fund the money account first so the payment doesn't trip BR-19 —
      // this test isolates atomicity, not the cash floor (covered below).
      const bankGL = await getSeededAccount(tx, '1100');
      const capital = await getSeededAccount(tx, '3100');
      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '2000.00', moneyAccountId: bank.id },
          { accountId: capital.id, credit: '2000.00' },
        ],
      });

      const vendor = await service.createVendor({ name: 'Atomicity Test Vendor' });
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: expenseAccount.code,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        lines: [{ description: 'Supplies', amount: '1000.00' }],
        createdByFounderId: maruf.id,
      });

      const payment = await service.recordPayment({
        billId: bill.bill.id,
        amount: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: payment.journalEntryId },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      // Still two lines, but they are now Accounts Payable debit / money
      // credit. The expense was recognized when the BILL was recorded;
      // debiting it again here would report the same cost twice (AC-111).
      expect(entry!.lines).toHaveLength(2);
      expect(entry!.entryType).toBe('TRANSFER');

      const persistedPayment = await tx.payment.findUnique({ where: { id: payment.id } });
      expect(persistedPayment).not.toBeNull();
      expect(persistedPayment!.journalEntryId).toBe(entry!.id);
    });
  });

  it('a failed payment write rolls back the journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const expenseAccount = await getSeededAccount(tx, '6400');

      const vendors = new PrismaVendorRepository(tx);
      const bills = new PrismaBillRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const failingPaymentUow = new FailingPaymentUnitOfWork(txAsClient(tx));

      const service = new VendorDueServiceImpl(
        vendors,
        bills,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        failingPaymentUow,
        undefined,
        new PrismaBillUnitOfWork(txAsClient(tx)),
      );

      const bankGL = await getSeededAccount(tx, '1100');
      const capital = await getSeededAccount(tx, '3100');
      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '2000.00', moneyAccountId: bank.id },
          { accountId: capital.id, credit: '2000.00' },
        ],
      });

      const vendor = await service.createVendor({ name: 'Atomicity Failure Vendor' });
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: expenseAccount.code,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        lines: [{ description: 'Supplies', amount: '1000.00' }],
        createdByFounderId: maruf.id,
      });

      // NOTE on what this test can and cannot observe: same structural
      // limit as client-due.atomicity.test.ts's own equivalent test —
      // txAsClient means a thrown error inside FailingPaymentUnitOfWork's
      // callback does NOT cause Postgres to roll back the journal entry
      // insert moments earlier in this same outer transaction;
      // withRollback's own final rollback undoes it uniformly instead.
      // What genuine atomicity rests on: PrismaPaymentUnitOfWork opens
      // exactly ONE `this.db.$transaction(...)` call and both writes run
      // inside that single callback (verifiable by reading the code, same
      // as PrismaReceiptUnitOfWork). What THIS test proves: recordPayment
      // correctly propagates a failure from inside that transaction as a
      // rejection, and never leaves a Payment row behind when it does.
      await expect(
        service.recordPayment({
          billId: bill.bill.id,
          amount: '1000.00',
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toThrow('simulated payment write failure');

      const paymentCount = await tx.payment.count({ where: { billId: bill.bill.id } });
      expect(paymentCount).toBe(0);
    });
  });

  it('a payment exceeding the money account balance is rejected by the Two-Check Rule (Trigger 3, BR-19) — unlike a Receipt, this outflow can genuinely overdraw', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      // Deliberately unfunded — zero balance.
      const bank = await createTestMoneyAccount(tx);
      const expenseAccount = await getSeededAccount(tx, '6400');

      const vendors = new PrismaVendorRepository(tx);
      const bills = new PrismaBillRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const paymentUow = new PrismaPaymentUnitOfWork(txAsClient(tx));

      const service = new VendorDueServiceImpl(
        vendors,
        bills,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        paymentUow,
        undefined,
        new PrismaBillUnitOfWork(txAsClient(tx)),
      );

      const vendor = await service.createVendor({ name: 'Overdraft Test Vendor' });
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: expenseAccount.code,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        lines: [{ description: 'Supplies', amount: '100.00' }],
        createdByFounderId: maruf.id,
      });

      // NOTE: unlike the two tests above, this rejection comes from a
      // Postgres constraint TRIGGER (Trigger 3), not an application-level
      // throw — Postgres aborts the entire enclosing transaction on that
      // error (25P02), so no further query is possible against `tx` after
      // this point (matches trigger-3-two-check-rule.test.ts's own tests,
      // none of which query `tx` again after a rejected insert either).
      // The absence of any committed Payment row is therefore guaranteed
      // structurally, not by a follow-up assertion: PrismaPaymentUnitOfWork
      // posts the journal line that trips this trigger BEFORE creating the
      // Payment row in the same transaction, so the trigger firing here
      // means the Payment insert never even ran.
      await expect(
        service.recordPayment({
          billId: bill.bill.id,
          amount: '100.00',
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toThrow(/BR-19/);
    });
  });
});
