import { Prisma } from '@prisma/client';
import { eventBus } from '../../../../src/events/event-bus.js';
import { generateId } from '../../../../src/lib/id.js';
import { BalanceEngineImpl } from '../../../../src/services/balance-engine/balance-engine.service.js';
import { PrismaCashBasisRepository } from '../../../../src/services/report-service/basis/cash-basis-reader.js';
import { ReportServiceImpl } from '../../../../src/services/report-service/report.service.js';
import { unavailableLoanSplitProvider } from '../../../../src/services/report-service/statement-support.js';
import {
  checkDeferredConstraintsNow,
  createTestClient,
  createTestMoneyAccount,
  createTestVendor,
  getSeededAccount,
  getSeededFounders,
  insertJournalLine,
} from '../../../helpers/db-test.js';
import { txRepositories } from '../../../helpers/tx-repositories.js';

/**
 * THE SEPTEMBER 2044 BASIS LEDGER — six events, one per category of
 * TR-RPT-03's cash-basis rule, with every figure worked out by hand.
 *
 * Shared between the report tests (which assert the two bases are computed
 * correctly) and the INV-18 verification tests (which CORRUPT it and assert
 * the check notices). Shared rather than duplicated for the same reason
 * `september-ledger.ts` is: the invariant tests manufacture broken states on
 * top of a correct one, so the "correct" half has to be the same ledger the
 * report tests prove correct — otherwise a change to one could quietly stop
 * the other testing what it claims to.
 *
 *   1. INVOICE issued           4100 Revenue        CREDIT 100,000.00
 *                               1200 Receivable     DEBIT  100,000.00
 *   2. RECEIPT against it       1100 Bank           DEBIT   60,000.00
 *                               1200 Receivable     CREDIT  60,000.00
 *   3. BILL recorded            6100 Facilities     DEBIT   50,000.00
 *                               2100 Payable        CREDIT  50,000.00
 *   4. PAYMENT against it       2100 Payable        DEBIT   30,000.00
 *                               1100 Bank           CREDIT  30,000.00
 *   5. Office expense, paid     6900 Office         DEBIT   20,000.00
 *      (no provenance stamp)    1100 Bank           CREDIT  20,000.00
 *   6. Depreciation             6700 Depreciation   DEBIT   10,000.00
 *                               1500 Fixed Assets   CREDIT  10,000.00
 *
 * Accrual net income 20,000.00; cash-basis net income 10,000.00. The full
 * working, including the reconciliation identity, is in cash-basis.test.ts.
 *
 * September 2044 is chosen so nothing in the seeded statutory year can reach
 * it, and so no test that depends on "today" can see these rows.
 */

export const SEPTEMBER_START = utc('2044-09-01');
export const SEPTEMBER_END = utc('2044-09-30');
export const IN_SEPTEMBER = utc('2044-09-15');
export const PERIOD = { startDate: SEPTEMBER_START, endDate: SEPTEMBER_END };

export function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

export const money = (value: string): Prisma.Decimal => new Prisma.Decimal(value);

export async function makeReports(tx: Prisma.TransactionClient) {
  const repos = txRepositories(tx);
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  return new ReportServiceImpl(
    repos.accounts,
    repos.accountResolver,
    repos.founders,
    repos.reports,
    balances,
    eventBus,
    repos.journalLines,
    unavailableLoanSplitProvider,
    // Scoped to the SAME transaction. A cash-basis repository on the global
    // client would read committed data while the accrual column read this
    // transaction's, and the comparison would be between two different books.
    new PrismaCashBasisRepository(tx),
  );
}

/** The six events above, posted with the provenance stamps the real engines
 * write. Raw inserts through the triggers — the Scenario Test Library
 * convention — because the point is an exact ledger position, not a re-test
 * of the posting services. */
export async function seedSeptember2044(tx: Prisma.TransactionClient) {
  const { maruf } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx, { name: 'Basis Bank' });
  const client = await createTestClient(tx, { name: 'Basis Client' });
  const vendor = await createTestVendor(tx, { name: 'Basis Vendor' });

  const revenue = await getSeededAccount(tx, '4100');
  const receivable = await getSeededAccount(tx, '1200');
  const facilities = await getSeededAccount(tx, '6100');
  const payable = await getSeededAccount(tx, '2100');
  const office = await getSeededAccount(tx, '6900');
  const depreciation = await getSeededAccount(tx, '6700');
  const fixedAssets = await getSeededAccount(tx, '1500');

  // Created directly rather than through `insertJournalEntry`, because the
  // shared helper carries no `sourceType` — and the provenance stamp is the
  // one field this whole suite is about. A fixture that quietly dropped it
  // would test a filter with nothing to filter.
  const post = async (
    sourceType: string | undefined,
    lines: { accountId: string; debit?: string; credit?: string; moneyAccountId?: string }[],
    reason: string,
  ) => {
    const entry = await tx.journalEntry.create({
      data: {
        id: generateId(),
        entryType: 'REVENUE',
        entryDate: IN_SEPTEMBER,
        createdByFounderId: maruf.id,
        reason,
        ...(sourceType ? { sourceType, sourceId: generateId() } : {}),
      },
    });
    for (const line of lines) {
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: line.accountId,
        debit: line.debit ?? 0,
        credit: line.credit ?? 0,
        ...(line.moneyAccountId ? { moneyAccountId: line.moneyAccountId } : {}),
      });
    }
    return entry;
  };

  // 1 + 2 — the sale, earned in full and collected in part.
  const invoiceEntry = await post(
    'INVOICE',
    [
      { accountId: receivable.id, debit: '100000.00' },
      { accountId: revenue.id, credit: '100000.00' },
    ],
    'Invoice issued',
  );
  const invoice = await tx.invoice.create({
    data: {
      id: generateId(),
      clientId: client.id,
      revenueAccountId: revenue.id,
      createdByFounderId: maruf.id,
      issueDate: IN_SEPTEMBER,
      dueDate: SEPTEMBER_END,
      subtotal: '100000.00',
      journalEntryId: invoiceEntry.id,
    },
  });
  const receiptEntry = await post(
    'RECEIPT',
    [
      {
        accountId: (await getSeededAccount(tx, '1100')).id,
        debit: '60000.00',
        moneyAccountId: bank.id,
      },
      { accountId: receivable.id, credit: '60000.00' },
    ],
    'Receipt against the invoice',
  );
  await tx.receipt.create({
    data: {
      id: generateId(),
      invoiceId: invoice.id,
      amount: '60000.00',
      moneyAccountId: bank.id,
      receivedDate: IN_SEPTEMBER,
      journalEntryId: receiptEntry.id,
      createdByFounderId: maruf.id,
    },
  });

  // 3 + 4 — the purchase, incurred in full and paid in part.
  const billEntry = await post(
    'BILL',
    [
      { accountId: facilities.id, debit: '50000.00' },
      { accountId: payable.id, credit: '50000.00' },
    ],
    'Bill recorded',
  );
  const bill = await tx.bill.create({
    data: {
      id: generateId(),
      vendorId: vendor.id,
      categoryAccountId: facilities.id,
      createdByFounderId: maruf.id,
      billDate: IN_SEPTEMBER,
      dueDate: SEPTEMBER_END,
      subtotal: '50000.00',
      journalEntryId: billEntry.id,
    },
  });
  const paymentEntry = await post(
    'PAYMENT',
    [
      { accountId: payable.id, debit: '30000.00' },
      {
        accountId: (await getSeededAccount(tx, '1100')).id,
        credit: '30000.00',
        moneyAccountId: bank.id,
      },
    ],
    'Payment against the bill',
  );
  await tx.payment.create({
    data: {
      id: generateId(),
      billId: bill.id,
      amount: '30000.00',
      moneyAccountId: bank.id,
      paidDate: IN_SEPTEMBER,
      journalEntryId: paymentEntry.id,
      createdByFounderId: maruf.id,
    },
  });

  // 5 — a cost paid the moment it was incurred, with no provenance stamp:
  // both bases already agree about it, and the filter must leave it alone.
  await post(
    undefined,
    [
      { accountId: office.id, debit: '20000.00' },
      {
        accountId: (await getSeededAccount(tx, '1100')).id,
        credit: '20000.00',
        moneyAccountId: bank.id,
      },
    ],
    'Office expense paid in cash',
  );

  // 6 — depreciation. TR-RPT-03 category 1: excluded entirely, because no
  // cash ever moves.
  await post(
    'ASSET',
    [
      { accountId: depreciation.id, debit: '10000.00' },
      { accountId: fixedAssets.id, credit: '10000.00' },
    ],
    'Monthly depreciation',
  );

  await checkDeferredConstraintsNow(tx);
  return { maruf, invoice, bill, receiptEntry, paymentEntry };
}
