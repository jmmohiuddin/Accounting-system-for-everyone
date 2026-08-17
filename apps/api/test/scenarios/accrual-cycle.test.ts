import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { generateId } from '../../src/lib/id.js';
import { PrismaAccountRepository } from '../../src/repositories/account-repository/account.repository.js';
import { PrismaBillRepository } from '../../src/repositories/bill-repository/bill.repository.js';
import { PrismaBillUnitOfWork } from '../../src/repositories/bill-unit-of-work/bill-unit-of-work.js';
import { PrismaClientRepository } from '../../src/repositories/client-repository/client.repository.js';
import { PrismaCreditNoteUnitOfWork } from '../../src/repositories/credit-note-unit-of-work/credit-note-unit-of-work.js';
import { PrismaDealRepository } from '../../src/repositories/deal-repository/deal.repository.js';
import { PrismaInvoiceRepository } from '../../src/repositories/invoice-repository/invoice.repository.js';
import { PrismaInvoiceUnitOfWork } from '../../src/repositories/invoice-unit-of-work/invoice-unit-of-work.js';
import { PrismaJournalUnitOfWork } from '../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaPaymentUnitOfWork } from '../../src/repositories/payment-unit-of-work/payment-unit-of-work.js';
import { PrismaReceiptUnitOfWork } from '../../src/repositories/receipt-unit-of-work/receipt-unit-of-work.js';
import { PrismaVendorRepository } from '../../src/repositories/vendor-repository/vendor.repository.js';
import { AccountResolverImpl } from '../../src/services/account-resolver/account-resolver.service.js';
import { ClientDueServiceImpl } from '../../src/services/client-due-service/client-due.service.js';
import { JournalPostingServiceImpl } from '../../src/services/journal-posting/journal-posting.service.js';
import { VendorDueServiceImpl } from '../../src/services/vendor-due-service/vendor-due.service.js';
import { computeSystemWideTotals } from '../../src/verification/balance-utils.js';
import {
  createTestMoneyAccount,
  getFounderEquityAccounts,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import { txAsClient } from '../helpers/tx-as-client.js';

/**
 * THE ACCRUAL CYCLE, end to end, against the real database and real
 * services — the test this whole conversion exists to make passable.
 *
 * Before it, N-FOS was structurally cash-basis (audit AUD-03 / C-05):
 * invoices and bills never posted, revenue was recognized when cash
 * ARRIVED, expense when cash LEFT, and `1200 Accounts Receivable` /
 * `2100 Accounts Payable` carried permanently zero balances. Ten of the
 * seventeen "incorrect" audit findings followed from that one defect, and
 * no correct Balance Sheet was possible.
 *
 * Every figure asserted below is hand-computed in the comment above it.
 * The single most important assertion in the file is the negative one:
 * REVENUE DOES NOT MOVE WHEN A CUSTOMER PAYS. If that ever fails, the
 * system is double-counting its own sales.
 *
 * Balances are re-derived straight from journal_lines rather than read
 * from any service (principle A4: verification never trusts the
 * production path to grade its own homework).
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** Debit-minus-credit across every line touching one Chart of Accounts
 * row — the natural balance for an ASSET or EXPENSE account, and the
 * negation of one for LIABILITY/EQUITY/REVENUE. Derived here with one
 * aggregate, never through Balance Engine. */
async function accountBalance(
  tx: Prisma.TransactionClient,
  accountId: string,
): Promise<Prisma.Decimal> {
  const { _sum } = await tx.journalLine.aggregate({
    where: { accountId },
    _sum: { debit: true, credit: true },
  });
  return (_sum.debit ?? new Prisma.Decimal(0)).minus(_sum.credit ?? new Prisma.Decimal(0));
}

/** Credit-minus-debit — the natural balance for a LIABILITY or REVENUE
 * account, spelled out so an assertion reads the way an accountant would
 * state it ("revenue stands at 1000.00 credit"). */
async function creditBalance(
  tx: Prisma.TransactionClient,
  accountId: string,
): Promise<Prisma.Decimal> {
  return (await accountBalance(tx, accountId)).negated();
}

async function moneyLocationBalance(
  tx: Prisma.TransactionClient,
  moneyAccountId: string,
): Promise<Prisma.Decimal> {
  const { _sum } = await tx.journalLine.aggregate({
    where: { moneyAccountId },
    _sum: { debit: true, credit: true },
  });
  return (_sum.debit ?? new Prisma.Decimal(0)).minus(_sum.credit ?? new Prisma.Decimal(0));
}

/** INV-03 re-derived over the whole ledger. Asserted after every step, not
 * just at the end: an entry that unbalances the books is worth catching at
 * the step that posted it. */
async function expectLedgerBalanced(tx: Prisma.TransactionClient): Promise<void> {
  const { totalDebit, totalCredit } = await computeSystemWideTotals(tx);
  expect(totalDebit.toFixed(2)).toBe(totalCredit.toFixed(2));
}

async function buildClientDueService(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  const deals = new PrismaDealRepository(tx);
  const resolver = new AccountResolverImpl(accounts);
  const service = new ClientDueServiceImpl(
    new PrismaClientRepository(tx),
    new PrismaInvoiceRepository(tx),
    accounts,
    resolver,
    new PrismaMoneyAccountRepository(tx),
    new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx))),
    new PrismaReceiptUnitOfWork(txAsClient(tx)),
    undefined,
    deals,
    new PrismaInvoiceUnitOfWork(txAsClient(tx)),
    new PrismaCreditNoteUnitOfWork(txAsClient(tx)),
  );
  return { service, deals, resolver };
}

async function buildVendorDueService(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  const resolver = new AccountResolverImpl(accounts);
  const journalPosting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));
  const service = new VendorDueServiceImpl(
    new PrismaVendorRepository(tx),
    new PrismaBillRepository(tx),
    accounts,
    resolver,
    new PrismaMoneyAccountRepository(tx),
    journalPosting,
    new PrismaPaymentUnitOfWork(txAsClient(tx)),
    undefined,
    new PrismaBillUnitOfWork(txAsClient(tx)),
  );
  return { service, resolver, journalPosting };
}

describe.skipIf(!dbAvailable)('The accrual cycle (live database)', () => {
  it('issue → AR rises and revenue is recognized → partial payment → AR falls, cash rises, REVENUE UNCHANGED → rest → AR is zero', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'Accrual Cycle Bank' });
      const revenueAccount = await getSeededAccount(tx, '4100');

      const { service, deals, resolver } = await buildClientDueService(tx);
      // By ROLE, never by code (R-11) — the same lookup the engine makes.
      const arAccount = await resolver.resolve('ACCOUNTS_RECEIVABLE');
      const vatAccount = await resolver.resolve('TAX_PAYABLE');

      const client = await service.createClient({ name: 'Accrual Cycle Client' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Accrual Cycle Deal',
        totalValue: '1000.00',
        startDate: new Date(),
        createdByFounderId: maruf.id,
      });

      // Opening state: this money location holds nothing, and none of the
      // three accounts under test have been touched by this transaction.
      const openingAr = await accountBalance(tx, arAccount.id);
      const openingRevenue = await creditBalance(tx, revenueAccount.id);
      const openingVat = await creditBalance(tx, vatAccount.id);
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('0.00');

      // ── STEP 1: ISSUE THE INVOICE ─────────────────────────────────────
      // Hand-computed: two lines, 600.00 + 400.00 = 1000.00 subtotal. VAT
      // at the flat 5% = 50.00. The client owes 1050.00 gross.
      //   Dr Accounts Receivable  1050.00
      //     Cr Project Revenue              1000.00
      //     Cr VAT Payable                     50.00
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: revenueAccount.code,
        vatExempt: false,
        taxAmount: '50.00',
        lines: [
          { description: 'Design', amount: '600.00' },
          { description: 'Development', amount: '400.00' },
        ],
        createdByFounderId: maruf.id,
      });

      // The invoice is no longer a subledger record that never touched the
      // ledger — this link is the accrual conversion in one field.
      expect(invoice.invoice.journalEntryId).toBeTruthy();
      const issueEntry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: invoice.invoice.journalEntryId! },
        include: { lines: true },
      });
      expect(issueEntry.sourceType).toBe('INVOICE');
      expect(issueEntry.sourceId).toBe(invoice.invoice.id);
      expect(issueEntry.lines).toHaveLength(3);

      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('1050.00');
      expect((await creditBalance(tx, revenueAccount.id)).minus(openingRevenue).toFixed(2)).toBe(
        '1000.00',
      );
      expect((await creditBalance(tx, vatAccount.id)).minus(openingVat).toFixed(2)).toBe('50.00');
      // Nothing has been received. Revenue was recognized anyway — that is
      // what accrual MEANS, and what the old system got wrong.
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('0.00');
      await expectLedgerBalanced(tx);

      // ── STEP 2: THE CLIENT PAYS PART OF IT ────────────────────────────
      // Hand-computed: 400.00 received against 1050.00 owed.
      //   Dr Bank                  400.00
      //     Cr Accounts Receivable          400.00
      // AR falls 1050.00 - 400.00 = 650.00. Cash rises to 400.00.
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '400.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('650.00');
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('400.00');

      // ★ THE HEART OF THIS CHANGE ★
      // Revenue is STILL exactly 1000.00 and VAT Payable is STILL exactly
      // 50.00. Not 1400.00, not 1381.00 — a customer payment is not a sale
      // (AC-106). The old cash-basis path credited revenue here, which
      // counted the same 1000.00 twice over the life of the invoice.
      expect((await creditBalance(tx, revenueAccount.id)).minus(openingRevenue).toFixed(2)).toBe(
        '1000.00',
      );
      expect((await creditBalance(tx, vatAccount.id)).minus(openingVat).toFixed(2)).toBe('50.00');
      await expectLedgerBalanced(tx);

      const afterPartial = await service.getInvoice(invoice.invoice.id);
      expect(afterPartial.status).toBe('PARTIALLY_PAID');
      expect(afterPartial.outstandingAmount.toFixed(2)).toBe('650.00');
      // The subledger and the ledger agree to the cent — which is the
      // whole point of the receivable being real.
      expect(afterPartial.outstandingAmount.toFixed(2)).toBe(
        (await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2),
      );

      // ── STEP 3: THE CLIENT PAYS THE REST ──────────────────────────────
      // Hand-computed: 650.00 remaining.
      //   Dr Bank                  650.00
      //     Cr Accounts Receivable          650.00
      // AR falls to 0.00. Cash reaches 400.00 + 650.00 = 1050.00, the full
      // gross — the business collected the VAT too, and still owes it.
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '650.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('0.00');
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('1050.00');
      // Unchanged across the entire cycle: recognized once, at issue.
      expect((await creditBalance(tx, revenueAccount.id)).minus(openingRevenue).toFixed(2)).toBe(
        '1000.00',
      );
      expect((await creditBalance(tx, vatAccount.id)).minus(openingVat).toFixed(2)).toBe('50.00');
      await expectLedgerBalanced(tx);

      const afterFull = await service.getInvoice(invoice.invoice.id);
      expect(afterFull.status).toBe('PAID');
      expect(afterFull.outstandingAmount.toFixed(2)).toBe('0.00');

      // Neither settlement entry touched a revenue account at all — stated
      // directly against the persisted lines, not just against balances.
      const settlementEntries = await tx.journalEntry.findMany({
        where: { sourceType: 'RECEIPT' },
        include: { lines: true },
      });
      expect(settlementEntries).toHaveLength(2);
      for (const entry of settlementEntries) {
        expect(entry.entryType).toBe('TRANSFER');
        expect(entry.lines).toHaveLength(2);
        expect(entry.lines.map((line) => line.accountId)).not.toContain(revenueAccount.id);
        expect(entry.lines.map((line) => line.accountId)).not.toContain(vatAccount.id);
      }
    });
  });

  it('a bad debt write-off clears the receivable without cash, and revenue still does not move', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');

      const { service, deals, resolver } = await buildClientDueService(tx);
      const arAccount = await resolver.resolve('ACCOUNTS_RECEIVABLE');
      const badDebtAccount = await resolver.resolve('BAD_DEBT_EXPENSE');

      const client = await service.createClient({ name: 'Write-off Client' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Write-off Deal',
        totalValue: '800.00',
        startDate: new Date(),
        createdByFounderId: maruf.id,
      });

      const openingAr = await accountBalance(tx, arAccount.id);
      const openingRevenue = await creditBalance(tx, revenueAccount.id);
      const openingBadDebt = await accountBalance(tx, badDebtAccount.id);

      // Hand-computed: an 800.00 VAT-exempt invoice puts 800.00 into
      // Accounts Receivable and recognizes 800.00 of revenue.
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: revenueAccount.code,
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '800.00' }],
        createdByFounderId: maruf.id,
      });
      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('800.00');

      // The client never pays.
      //   Dr Bad Debt Expense      800.00
      //     Cr Accounts Receivable          800.00
      const creditNote = await service.recordCreditNote({
        invoiceId: invoice.invoice.id,
        amount: '800.00',
        kind: 'BAD_DEBT_WRITE_OFF',
        reason: 'Client entered liquidation',
        createdByFounderId: maruf.id,
      });

      const noteEntry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: creditNote.journalEntryId },
        include: { lines: true },
      });
      expect(noteEntry.sourceType).toBe('CREDIT_NOTE');
      expect(noteEntry.sourceId).toBe(creditNote.id);
      expect(noteEntry.lines).toHaveLength(2);
      // No cash moved: not one line names a Money Location.
      expect(noteEntry.lines.every((line) => line.moneyAccountId === null)).toBe(true);

      // The receivable is gone and 800.00 of expense has been recognized.
      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('0.00');
      expect((await accountBalance(tx, badDebtAccount.id)).minus(openingBadDebt).toFixed(2)).toBe(
        '800.00',
      );
      // Revenue is untouched — the sale genuinely happened; what failed was
      // collection. That distinction is only expressible under accrual.
      expect((await creditBalance(tx, revenueAccount.id)).minus(openingRevenue).toFixed(2)).toBe(
        '800.00',
      );
      await expectLedgerBalanced(tx);

      const after = await service.getInvoice(invoice.invoice.id);
      expect(after.totalAmount.toFixed(2)).toBe('0.00');
      expect(after.outstandingAmount.toFixed(2)).toBe('0.00');
      expect(after.totalReceived.toFixed(2)).toBe('0.00');
    });
  });

  it('record bill → AP rises and expense is recognized → pay → AP falls, cash falls, EXPENSE UNCHANGED', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'Payables Cycle Bank' });
      const expenseAccount = await getSeededAccount(tx, '6400');

      const { service, resolver, journalPosting } = await buildVendorDueService(tx);
      const apAccount = await resolver.resolve('ACCOUNTS_PAYABLE');

      // Fund the money location first — a payment is an outflow and
      // Trigger 3 (BR-19) would otherwise reject it. Posted as a plain
      // capital contribution, the same way vendor-due.atomicity.test.ts
      // funds its own account.
      const bankGL = await getSeededAccount(tx, '1100');
      const { capital } = await getFounderEquityAccounts(tx, maruf.id);
      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '2000.00', moneyAccountId: bank.id },
          { accountId: capital.id, credit: '2000.00', founderId: maruf.id },
        ],
      });
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('2000.00');

      const openingAp = await creditBalance(tx, apAccount.id);
      const openingExpense = await accountBalance(tx, expenseAccount.id);

      const vendor = await service.createVendor({ name: 'Payables Cycle Vendor' });

      // ── STEP 1: RECORD THE BILL ───────────────────────────────────────
      // Hand-computed: 700.00 + 300.00 = 1000.00. Bills carry no VAT.
      //   Dr Professional Fees    1000.00
      //     Cr Accounts Payable             1000.00
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: expenseAccount.code,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        lines: [
          { description: 'Retainer', amount: '700.00' },
          { description: 'Filing fees', amount: '300.00' },
        ],
        createdByFounderId: maruf.id,
      });

      expect(bill.bill.journalEntryId).toBeTruthy();
      expect((await creditBalance(tx, apAccount.id)).minus(openingAp).toFixed(2)).toBe('1000.00');
      expect((await accountBalance(tx, expenseAccount.id)).minus(openingExpense).toFixed(2)).toBe(
        '1000.00',
      );
      // The expense is recognized even though not a cent has left.
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('2000.00');
      await expectLedgerBalanced(tx);

      // ── STEP 2: PAY PART OF IT ────────────────────────────────────────
      // Hand-computed: 400.00 paid against 1000.00 owed.
      //   Dr Accounts Payable      400.00
      //     Cr Bank                         400.00
      // AP falls to 600.00, cash falls to 2000.00 - 400.00 = 1600.00.
      await service.recordPayment({
        billId: bill.bill.id,
        amount: '400.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect((await creditBalance(tx, apAccount.id)).minus(openingAp).toFixed(2)).toBe('600.00');
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('1600.00');
      // ★ Expense has NOT moved (AC-111). Paying a supplier is not a cost.
      expect((await accountBalance(tx, expenseAccount.id)).minus(openingExpense).toFixed(2)).toBe(
        '1000.00',
      );
      await expectLedgerBalanced(tx);

      // ── STEP 3: PAY THE REST ──────────────────────────────────────────
      // Hand-computed: 600.00 remaining. AP falls to 0.00; cash to 1000.00.
      await service.recordPayment({
        billId: bill.bill.id,
        amount: '600.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect((await creditBalance(tx, apAccount.id)).minus(openingAp).toFixed(2)).toBe('0.00');
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('1000.00');
      expect((await accountBalance(tx, expenseAccount.id)).minus(openingExpense).toFixed(2)).toBe(
        '1000.00',
      );
      await expectLedgerBalanced(tx);

      const after = await service.getBill(bill.bill.id);
      expect(after.status).toBe('PAID');
      expect(after.outstandingAmount.toFixed(2)).toBe('0.00');

      const settlementEntries = await tx.journalEntry.findMany({
        where: { sourceType: 'PAYMENT' },
        include: { lines: true },
      });
      expect(settlementEntries).toHaveLength(2);
      for (const entry of settlementEntries) {
        expect(entry.entryType).toBe('TRANSFER');
        expect(entry.lines.map((line) => line.accountId)).not.toContain(expenseAccount.id);
      }
    });
  });

  it('one receipt settles two invoices, and each invoice knows its own share (FR-73)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'Allocation Bank' });
      const revenueAccount = await getSeededAccount(tx, '4100');

      const { service, deals, resolver } = await buildClientDueService(tx);
      const arAccount = await resolver.resolve('ACCOUNTS_RECEIVABLE');

      const client = await service.createClient({ name: 'Allocation Client' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Allocation Deal',
        totalValue: '1000.00',
        startDate: new Date(),
        createdByFounderId: maruf.id,
      });

      const openingAr = await accountBalance(tx, arAccount.id);

      async function issue(amount: string) {
        // FR-70 — unwrap the envelope here so every caller of this helper
        // keeps working on the invoice itself. The warnings are asserted
        // directly against `createInvoice` where they are the subject.
        const { created } = await service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: revenueAccount.code,
          vatExempt: true,
          taxAmount: '0.00',
          vatExemptReason: 'Export of services',
          lines: [{ description: 'Work', amount }],
          createdByFounderId: maruf.id,
        });
        return created;
      }

      // Hand-computed: 400.00 + 600.00 = 1000.00 receivable across two
      // invoices; one 1000.00 receipt clears both.
      const first = await issue('400.00');
      const second = await issue('600.00');
      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('1000.00');

      await service.recordReceipt({
        invoiceId: first.invoice.id,
        amount: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
        allocations: [
          { invoiceId: first.invoice.id, amount: '400.00' },
          { invoiceId: second.invoice.id, amount: '600.00' },
        ],
      });

      expect((await accountBalance(tx, arAccount.id)).minus(openingAr).toFixed(2)).toBe('0.00');
      expect((await moneyLocationBalance(tx, bank.id)).toFixed(2)).toBe('1000.00');
      await expectLedgerBalanced(tx);

      // Both invoices are settled — including the SECOND one, which the
      // receipt's own `invoiceId` does not name. That is precisely what the
      // one-to-one column could never express.
      expect((await service.getInvoice(first.invoice.id)).outstandingAmount.toFixed(2)).toBe(
        '0.00',
      );
      expect((await service.getInvoice(second.invoice.id)).outstandingAmount.toFixed(2)).toBe(
        '0.00',
      );

      const allocations = await tx.receiptAllocation.findMany({ orderBy: { createdAt: 'asc' } });
      expect(allocations.map((a) => a.amountApplied.toFixed(2))).toEqual(['400.00', '600.00']);
    });
  });
});
