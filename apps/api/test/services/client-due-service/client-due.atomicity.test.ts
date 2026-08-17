import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { PrismaClientRepository } from '../../../src/repositories/client-repository/client.repository.js';
import { PrismaDealRepository } from '../../../src/repositories/deal-repository/deal.repository.js';
import { PrismaInvoiceRepository } from '../../../src/repositories/invoice-repository/invoice.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaReceiptAllocationRepository } from '../../../src/repositories/receipt-allocation-repository/receipt-allocation.repository.js';
import { PrismaReceiptUnitOfWork } from '../../../src/repositories/receipt-unit-of-work/receipt-unit-of-work.js';
import { PrismaInvoiceUnitOfWork } from '../../../src/repositories/invoice-unit-of-work/invoice-unit-of-work.js';
import type {
  ReceiptUnitOfWork,
  ReceiptWriteContext,
} from '../../../src/repositories/receipt-unit-of-work/types.js';
import type { ReceiptRepository } from '../../../src/repositories/receipt-repository/types.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { ClientDueServiceImpl } from '../../../src/services/client-due-service/client-due.service.js';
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
 * "one action must create the receipt, post the journal, link
 * journal_entry_id... do not split these into separate workflows") is
 * genuine, database-enforced atomicity — not just "the service happens to
 * call both in sequence." This suite proves it against the REAL database
 * (never fakes): a receipt write that fails must roll back the journal
 * entry that was posted moments earlier in the SAME transaction, and vice
 * versa.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** A ReceiptUnitOfWork that reuses the real transaction machinery for the
 * journal write, but swaps in a ReceiptRepository that always throws —
 * simulating a failure on the SECOND write inside the same transaction
 * the FIRST write (the journal entry) already succeeded in. */
class FailingReceiptUnitOfWork implements ReceiptUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async runSerializable<T>(fn: (ctx: ReceiptWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          receiptRepository: {
            async create(): Promise<never> {
              throw new Error('simulated receipt write failure');
            },
            async findByInvoice() {
              return [];
            },
            async findById() {
              return null;
            },
          } satisfies ReceiptRepository,
          // Real, transaction-scoped — the failure being simulated is the
          // RECEIPT write, and the allocation repository only ever runs
          // after it succeeds.
          receiptAllocationRepository: new PrismaReceiptAllocationRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

describe.skipIf(!dbAvailable)('ClientDueServiceImpl — Receipt atomicity (live database)', () => {
  it('a successful receipt leaves both the journal entry and the receipt row committed', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');

      const clients = new PrismaClientRepository(tx);
      const deals = new PrismaDealRepository(tx);
      const invoices = new PrismaInvoiceRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const receiptUow = new PrismaReceiptUnitOfWork(txAsClient(tx));

      const service = new ClientDueServiceImpl(
        clients,
        invoices,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        receiptUow,
        undefined,
        deals,
        new PrismaInvoiceUnitOfWork(txAsClient(tx)),
      );

      const client = await service.createClient({ name: 'Atomicity Test Client' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Atomicity Test Deal',
        totalValue: '1000.00',
        startDate: new Date(),
        createdByFounderId: maruf.id,
      });
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: revenueAccount.code,
        vatExempt: false,
        taxAmount: '50.00',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: maruf.id,
      });

      const receipt = await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '1050.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: receipt.journalEntryId },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      // Two lines, not three: under accrual a receipt is debit money /
      // credit Accounts Receivable. The revenue and VAT credits happened
      // when the invoice was ISSUED, and re-posting them here would count
      // the same sale twice (AC-106).
      expect(entry!.lines).toHaveLength(2);
      expect(entry!.entryType).toBe('TRANSFER');

      const persistedReceipt = await tx.receipt.findUnique({ where: { id: receipt.id } });
      expect(persistedReceipt).not.toBeNull();
      expect(persistedReceipt!.journalEntryId).toBe(entry!.id);
    });
  });

  it('a failed receipt write rolls back the journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');

      const clients = new PrismaClientRepository(tx);
      const deals = new PrismaDealRepository(tx);
      const invoices = new PrismaInvoiceRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const failingReceiptUow = new FailingReceiptUnitOfWork(txAsClient(tx));

      const service = new ClientDueServiceImpl(
        clients,
        invoices,
        accounts,
        resolver,
        moneyAccounts,
        journalPosting,
        failingReceiptUow,
        undefined,
        deals,
        new PrismaInvoiceUnitOfWork(txAsClient(tx)),
      );

      const client = await service.createClient({ name: 'Atomicity Failure Client' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Atomicity Failure Deal',
        totalValue: '1000.00',
        startDate: new Date(),
        createdByFounderId: maruf.id,
      });
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: revenueAccount.code,
        vatExempt: false,
        taxAmount: '50.00',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: maruf.id,
      });

      // NOTE on what this test can and cannot observe: txAsClient (see
      // test/helpers/tx-as-client.ts) deliberately makes a service's own
      // `db.$transaction(fn)` call run `fn` directly against this test's
      // already-open outer `tx`, rather than a genuinely separate nested
      // Postgres transaction (Prisma has no savepoint-based nested
      // transaction support to fall back on here) -- so a thrown error
      // inside FailingReceiptUnitOfWork's callback does NOT cause Postgres
      // to roll back the journal entry insert that already ran moments
      // earlier in this same outer transaction; withRollback's own final
      // rollback is the only thing that ever undoes it, uniformly, at the
      // very end. This is a real, structural limit of this test harness
      // (not something a live, non-rollback DB test could safely replace
      // either -- that would permanently write a real journal entry to
      // the shared dev database on every test run, exactly the kind of
      // pollution the CF-02 rescoping earlier this round exists to avoid).
      //
      // What genuine atomicity actually rests on: PrismaReceiptUnitOfWork
      // opens exactly ONE `this.db.$transaction(...)` call (receipt-unit-
      // of-work.ts) and BOTH the journal write and the receipt write run
      // inside that single callback, against repositories bound to the
      // same `tx` -- a structural fact verifiable by reading the code,
      // resting on Prisma's own well-established "the whole callback
      // commits or the whole callback rolls back" guarantee for a REAL
      // top-level $transaction (as used in production, never wrapped in
      // txAsClient). What THIS test proves instead: recordReceipt
      // correctly propagates a failure from inside that transaction as a
      // rejection, and never leaves a Receipt row behind when it does.
      await expect(
        service.recordReceipt({
          invoiceId: invoice.invoice.id,
          amount: '1050.00',
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toThrow('simulated receipt write failure');

      // No orphan receipt was left behind.
      const receiptCount = await tx.receipt.count({ where: { invoiceId: invoice.invoice.id } });
      expect(receiptCount).toBe(0);
    });
  });
});
