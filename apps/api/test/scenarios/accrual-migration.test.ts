import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { generateId } from '../../src/lib/id.js';
import { AccrualMigrationServiceImpl } from '../../src/services/accrual-migration/accrual-migration.service.js';
import { buildInvoiceRevenueSources } from '../../src/services/accrual-migration/plan.js';
import type { BackfillReport } from '../../src/services/accrual-migration/types.js';
import {
  createTestClient,
  createTestMoneyAccount,
  createTestVendor,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import { txAsClient } from '../helpers/tx-as-client.js';

/**
 * SCENARIO S-26 — THE ACCRUAL HISTORICAL BACKFILL, over a fixture book
 * kept in the OLD, CASH-BASIS SHAPE (Document 3 §14.3, roadmap 3.5/3.6).
 *
 * The development database has zero invoices, bills, receipts and
 * payments, so there is nothing real to convert and nothing real to grade
 * the conversion against. This file manufactures the history instead: two
 * invoices and two bills with NO `journalEntryId` at all, three receipts
 * and two payments whose journal entries credit revenue and debit expense
 * DIRECTLY — exactly what the old `recordReceipt`/`recordPayment` posted —
 * plus two entries from paths the conversion does not touch, so the gates
 * are exercised against a mixed book rather than a tidy one.
 *
 * ── Why there is no `bypassTriggersForTest` call in this file ────────────
 *
 * It is sanctioned for manufacturing states the normal path cannot
 * produce, and this fixture does not need it, which is itself worth
 * saying: an old cash-basis receipt entry is a PERFECTLY LEGAL LEDGER ROW.
 * It balances, its money location never goes negative, and Trigger 6 gives
 * it a real reference number. What changed in the accrual conversion was
 * the SYSTEM'S RULE about when revenue is recognized, not the validity of
 * any individual row — which is precisely why the old entries cannot
 * simply be deleted or rewritten, and why the conversion has to reverse
 * and replace them instead. Suspending the triggers to build this fixture
 * would have quietly asserted the opposite.
 *
 * ── Every figure below is hand-computed ─────────────────────────────────
 *
 * INVOICE A   issued 2026-03-05, subtotal 10,000.00 across two revenue
 *             categories (6,000.00 to 4100, 4,000.00 to 4200), 5% VAT =
 *             500.00, gross 10,500.00.
 *   receipt A1  2026-03-20  4,200.00  ->  VAT portion 4,200 x 500/10,500 =
 *                                         200.00, revenue portion 4,000.00
 *   receipt A2  2026-04-10  6,300.00  ->  VAT 300.00, revenue 6,000.00
 *   settled in full: 4,200 + 6,300 = 10,500.00.  Outstanding 0.00
 *
 * INVOICE B   issued 2026-04-02, subtotal 5,000.00, VAT-EXEMPT (0.00),
 *             one line carrying no per-line account, so it falls back to
 *             the invoice's own 4100.
 *   receipt B1  2026-04-25  2,000.00  ->  VAT 0.00, revenue 2,000.00
 *   Outstanding 5,000.00 - 2,000.00 = 3,000.00
 *
 * BILL C      dated 2026-03-10, 3,000.00, category 6100 Facilities.
 *   payment C1  2026-03-28  1,200.00   Outstanding 1,800.00
 *
 * BILL D      dated 2026-04-05, 800.00, category 6100.
 *   payment D1  2026-04-20  800.00     Outstanding 0.00
 *
 * UNTOUCHED BY THE CONVERSION (already cash-timed, and they must read
 * identically before and after):
 *   2026-03-25  direct marketing expense 500.00 (paid, never billed)
 *   2026-04-15  money deposit 1,500.00 straight to revenue
 *
 * MONEY LOCATION, in date order — never negative, which is what lets the
 * fixture be built through legal inserts and what the conversion's own
 * posting order has to preserve:
 *   +4,200 -> 4,200 | -500 -> 3,700 | -1,200 -> 2,500 | +6,300 -> 8,800
 *   +1,500 -> 10,300 | -800 -> 9,500 | +2,000 -> 11,500
 */

const dbAvailable = await isLiveDatabaseAvailable();

const D = (value: string) => new Prisma.Decimal(value);
const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);

interface Fixture {
  founderId: string;
  moneyAccountId: string;
  accounts: {
    bank: string;
    receivable: string;
    payable: string;
    vat: string;
    revenue4100: string;
    revenue4200: string;
    facilities: string;
    marketing: string;
  };
  invoiceA: string;
  invoiceB: string;
  billC: string;
  billD: string;
}

/**
 * Builds S-26. Every insert is a plain, legal write — the invoices and
 * bills simply omit `journalEntryId` (nullable exactly so a
 * pre-conversion row can exist), and each receipt/payment is given a
 * hand-posted entry in the old shape.
 */
async function buildS26(tx: Prisma.TransactionClient): Promise<Fixture> {
  const { maruf } = await getSeededFounders(tx);
  const [bank, receivable, payable, vat, revenue4100, revenue4200, facilities, marketing] =
    await Promise.all([
      getSeededAccount(tx, '1100'),
      getSeededAccount(tx, '1200'),
      getSeededAccount(tx, '2100'),
      getSeededAccount(tx, '2300'),
      getSeededAccount(tx, '4100'),
      getSeededAccount(tx, '4200'),
      getSeededAccount(tx, '6100'),
      getSeededAccount(tx, '6300'),
    ]);
  const money = await createTestMoneyAccount(tx, { name: 'S-26 Bank' });
  const client = await createTestClient(tx, { name: 'S-26 Client' });
  const vendor = await createTestVendor(tx, { name: 'S-26 Vendor' });

  // ── The subledger, with no ledger entries at all — the exact shape
  //    every invoice and bill predating the conversion is in.
  const invoiceA = await tx.invoice.create({
    data: {
      id: generateId(),
      clientId: client.id,
      revenueAccountId: revenue4100.id,
      createdByFounderId: maruf.id,
      issueDate: utc('2026-03-05'),
      dueDate: utc('2026-03-20'),
      subtotal: D('10000.00'),
      vatExempt: false,
      vatAmount: D('500.00'),
      lines: {
        create: [
          {
            id: generateId(),
            description: 'Design phase',
            amount: D('6000.00'),
            revenueAccountId: revenue4100.id,
          },
          {
            id: generateId(),
            description: 'Build phase (time & materials)',
            amount: D('4000.00'),
            revenueAccountId: revenue4200.id,
          },
        ],
      },
    },
  });

  const invoiceB = await tx.invoice.create({
    data: {
      id: generateId(),
      clientId: client.id,
      revenueAccountId: revenue4100.id,
      createdByFounderId: maruf.id,
      issueDate: utc('2026-04-02'),
      dueDate: utc('2026-04-17'),
      subtotal: D('5000.00'),
      vatExempt: true,
      vatExemptReason: 'Export of services',
      vatAmount: D('0.00'),
      // No per-line revenue account — falls back to the invoice's own.
      lines: { create: [{ id: generateId(), description: 'Retainer', amount: D('5000.00') }] },
    },
  });

  const billC = await tx.bill.create({
    data: {
      id: generateId(),
      vendorId: vendor.id,
      categoryAccountId: facilities.id,
      createdByFounderId: maruf.id,
      billDate: utc('2026-03-10'),
      dueDate: utc('2026-04-10'),
      subtotal: D('3000.00'),
      lines: {
        create: [{ id: generateId(), description: 'Studio rent Q1', amount: D('3000.00') }],
      },
    },
  });

  const billD = await tx.bill.create({
    data: {
      id: generateId(),
      vendorId: vendor.id,
      categoryAccountId: facilities.id,
      createdByFounderId: maruf.id,
      billDate: utc('2026-04-05'),
      dueDate: utc('2026-05-05'),
      subtotal: D('800.00'),
      lines: { create: [{ id: generateId(), description: 'Utilities', amount: D('800.00') }] },
    },
  });

  // ── The ledger, in the OLD shape, inserted in date order so the money
  //    location never dips below zero (Trigger 3 / BR-19 is a plain
  //    per-row AFTER INSERT check, not a deferred one).

  await recordOldReceipt(tx, {
    founderId: maruf.id,
    moneyAccountId: money.id,
    bankAccountId: bank.id,
    revenueAccountId: revenue4100.id,
    vatAccountId: vat.id,
    invoiceId: invoiceA.id,
    date: utc('2026-03-20'),
    amount: '4200.00',
    revenuePortion: '4000.00',
    vatPortion: '200.00',
  });

  // Untouched path #1: an expense paid on the spot, never billed. Already
  // cash-timed, so the conversion must leave it exactly where it is.
  const marketingEntry = await insertJournalEntry(tx, {
    entryType: 'EXPENSE',
    entryDate: utc('2026-03-25'),
    createdByFounderId: maruf.id,
    reason: 'Ad spend, paid directly',
  });
  await insertJournalLine(tx, {
    journalEntryId: marketingEntry.id,
    accountId: marketing.id,
    debit: '500.00',
  });
  await insertJournalLine(tx, {
    journalEntryId: marketingEntry.id,
    accountId: bank.id,
    credit: '500.00',
    moneyAccountId: money.id,
  });

  await recordOldPayment(tx, {
    founderId: maruf.id,
    moneyAccountId: money.id,
    bankAccountId: bank.id,
    expenseAccountId: facilities.id,
    billId: billC.id,
    date: utc('2026-03-28'),
    amount: '1200.00',
  });

  await recordOldReceipt(tx, {
    founderId: maruf.id,
    moneyAccountId: money.id,
    bankAccountId: bank.id,
    revenueAccountId: revenue4100.id,
    vatAccountId: vat.id,
    invoiceId: invoiceA.id,
    date: utc('2026-04-10'),
    amount: '6300.00',
    revenuePortion: '6000.00',
    vatPortion: '300.00',
  });

  // Untouched path #2: a money deposit straight to revenue.
  const depositEntry = await insertJournalEntry(tx, {
    entryType: 'REVENUE',
    entryDate: utc('2026-04-15'),
    createdByFounderId: maruf.id,
    reason: 'Direct deposit, no invoice',
  });
  await insertJournalLine(tx, {
    journalEntryId: depositEntry.id,
    accountId: bank.id,
    debit: '1500.00',
    moneyAccountId: money.id,
  });
  await insertJournalLine(tx, {
    journalEntryId: depositEntry.id,
    accountId: revenue4100.id,
    credit: '1500.00',
  });

  await recordOldPayment(tx, {
    founderId: maruf.id,
    moneyAccountId: money.id,
    bankAccountId: bank.id,
    expenseAccountId: facilities.id,
    billId: billD.id,
    date: utc('2026-04-20'),
    amount: '800.00',
  });

  await recordOldReceipt(tx, {
    founderId: maruf.id,
    moneyAccountId: money.id,
    bankAccountId: bank.id,
    revenueAccountId: revenue4100.id,
    vatAccountId: vat.id,
    invoiceId: invoiceB.id,
    date: utc('2026-04-25'),
    amount: '2000.00',
    revenuePortion: '2000.00',
    vatPortion: '0.00',
  });

  return {
    founderId: maruf.id,
    moneyAccountId: money.id,
    accounts: {
      bank: bank.id,
      receivable: receivable.id,
      payable: payable.id,
      vat: vat.id,
      revenue4100: revenue4100.id,
      revenue4200: revenue4200.id,
      facilities: facilities.id,
      marketing: marketing.id,
    },
    invoiceA: invoiceA.id,
    invoiceB: invoiceB.id,
    billC: billC.id,
    billD: billD.id,
  };
}

/** The OLD cash-basis receipt posting, reproduced exactly: debit the money
 * location, CREDIT REVENUE (and VAT Payable for the tax portion). This is
 * the shape the conversion exists to undo. */
async function recordOldReceipt(
  tx: Prisma.TransactionClient,
  p: {
    founderId: string;
    moneyAccountId: string;
    bankAccountId: string;
    revenueAccountId: string;
    vatAccountId: string;
    invoiceId: string;
    date: Date;
    amount: string;
    revenuePortion: string;
    vatPortion: string;
  },
) {
  const entry = await insertJournalEntry(tx, {
    entryType: 'REVENUE',
    entryDate: p.date,
    createdByFounderId: p.founderId,
    reason: 'Client payment received (cash basis)',
  });
  await insertJournalLine(tx, {
    journalEntryId: entry.id,
    accountId: p.bankAccountId,
    debit: p.amount,
    moneyAccountId: p.moneyAccountId,
  });
  await insertJournalLine(tx, {
    journalEntryId: entry.id,
    accountId: p.revenueAccountId,
    credit: p.revenuePortion,
  });
  if (new Prisma.Decimal(p.vatPortion).greaterThan(0)) {
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: p.vatAccountId,
      credit: p.vatPortion,
    });
  }
  return tx.receipt.create({
    data: {
      id: generateId(),
      invoiceId: p.invoiceId,
      amount: new Prisma.Decimal(p.amount),
      moneyAccountId: p.moneyAccountId,
      receivedDate: p.date,
      journalEntryId: entry.id,
      createdByFounderId: p.founderId,
    },
  });
}

/** The OLD cash-basis payment posting: DEBIT THE EXPENSE, credit the money
 * location. */
async function recordOldPayment(
  tx: Prisma.TransactionClient,
  p: {
    founderId: string;
    moneyAccountId: string;
    bankAccountId: string;
    expenseAccountId: string;
    billId: string;
    date: Date;
    amount: string;
  },
) {
  const entry = await insertJournalEntry(tx, {
    entryType: 'EXPENSE',
    entryDate: p.date,
    createdByFounderId: p.founderId,
    reason: 'Vendor payment made (cash basis)',
  });
  await insertJournalLine(tx, {
    journalEntryId: entry.id,
    accountId: p.expenseAccountId,
    debit: p.amount,
  });
  await insertJournalLine(tx, {
    journalEntryId: entry.id,
    accountId: p.bankAccountId,
    credit: p.amount,
    moneyAccountId: p.moneyAccountId,
  });
  return tx.payment.create({
    data: {
      id: generateId(),
      billId: p.billId,
      amount: new Prisma.Decimal(p.amount),
      moneyAccountId: p.moneyAccountId,
      paidDate: p.date,
      journalEntryId: entry.id,
      createdByFounderId: p.founderId,
    },
  });
}

// ── Independent re-derivations (principle A4: verification never trusts
//    the production path to grade its own homework). Every figure asserted
//    below is computed here, straight from journal_lines, never read back
//    from the service that produced it. ────────────────────────────────

/** Every journal entry and line, serialized, keyed by id — the immutability
 * baseline. JSON is exact here: Prisma.Decimal serializes to its own string
 * and Date to ISO, so a changed paisa or a changed date is a changed
 * string. */
async function snapshotLedger(tx: Prisma.TransactionClient) {
  const [entries, lines] = await Promise.all([
    tx.journalEntry.findMany({ orderBy: { id: 'asc' } }),
    tx.journalLine.findMany({ orderBy: { id: 'asc' } }),
  ]);
  return {
    entries: new Map(entries.map((row) => [row.id, JSON.stringify(row)])),
    lines: new Map(lines.map((row) => [row.id, JSON.stringify(row)])),
  };
}

async function accountBalance(
  tx: Prisma.TransactionClient,
  accountId: string,
): Promise<Prisma.Decimal> {
  const { _sum } = await tx.journalLine.aggregate({
    where: { accountId },
    _sum: { debit: true, credit: true },
  });
  return (_sum.debit ?? D('0')).minus(_sum.credit ?? D('0'));
}

async function moneyBalance(
  tx: Prisma.TransactionClient,
  moneyAccountId: string,
): Promise<Prisma.Decimal> {
  const { _sum } = await tx.journalLine.aggregate({
    where: { moneyAccountId },
    _sum: { debit: true, credit: true },
  });
  return (_sum.debit ?? D('0')).minus(_sum.credit ?? D('0'));
}

/** Revenue (credit-normal) and expense (debit-normal) recognized in one
 * calendar month, straight from the ledger. Deliberately re-implemented
 * here rather than imported from the migration's own cash-basis module. */
async function ledgerMonth(
  tx: Prisma.TransactionClient,
  month: string,
): Promise<{ revenue: string; expense: string }> {
  const from = new Date(`${month}-01T00:00:00.000Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0));
  const lines = await tx.journalLine.findMany({
    where: { journalEntry: { entryDate: { gte: from, lte: to } } },
    include: { account: { select: { type: true } } },
  });

  let revenue = D('0');
  let expense = D('0');
  for (const line of lines) {
    if (line.account.type === 'REVENUE') revenue = revenue.plus(line.credit).minus(line.debit);
    if (line.account.type === 'EXPENSE') expense = expense.plus(line.debit).minus(line.credit);
  }
  return { revenue: revenue.toFixed(2), expense: expense.toFixed(2) };
}

function gate(report: BackfillReport, id: string) {
  const found = report.gates.find((g) => g.id === id);
  if (!found) throw new Error(`No gate ${id} in the report`);
  return found;
}

// ── The pure part, no database in the way ─────────────────────────────────

describe('buildInvoiceRevenueSources', () => {
  const invoice = { subtotal: D('10000.00'), revenueAccountId: 'invoice-account' };

  it('splits the subtotal across the lines when they reconcile to it', () => {
    expect(
      buildInvoiceRevenueSources(invoice, [
        { amount: D('6000.00'), revenueAccountId: 'line-account' },
        { amount: D('4000.00'), revenueAccountId: null },
      ]),
    ).toEqual([
      { amount: D('6000.00'), revenueAccountId: 'line-account' },
      // Null falls back to the invoice's own account — the V1 shape.
      { amount: D('4000.00'), revenueAccountId: 'invoice-account' },
    ]);
  });

  it('credits the whole stored subtotal to the invoice account when there are no lines', () => {
    expect(buildInvoiceRevenueSources(invoice, [])).toEqual([
      { amount: D('10000.00'), revenueAccountId: 'invoice-account' },
    ]);
  });

  it('trusts the stored subtotal, not the lines, when the two disagree', () => {
    // The subledger's own due calculation uses `subtotal`, so the Accounts
    // Receivable debit must too — otherwise Gate 3 would fail, correctly.
    expect(
      buildInvoiceRevenueSources(invoice, [{ amount: D('9999.99'), revenueAccountId: 'line' }]),
    ).toEqual([{ amount: D('10000.00'), revenueAccountId: 'invoice-account' }]);
  });
});

// ── S-26, against the real database ───────────────────────────────────────

describe.skipIf(!dbAvailable)('S-26 — the accrual historical backfill (live database)', () => {
  it('dry run reports the whole conversion, passes all three gates, and writes absolutely nothing', async () => {
    await withRollback(
      async (tx) => {
        const fixture = await buildS26(tx);
        const before = await snapshotLedger(tx);

        const service = new AccrualMigrationServiceImpl(txAsClient(tx));
        const report = await service.runBackfill(); // no argument: dry run IS the default

        expect(report.committed).toBe(false);
        expect(report.status).toBe('PASS');

        // 2 invoices + 2 bills + 3 receipt pairs + 2 payment pairs = 14.
        expect(report.counts.invoicesConverted).toBe(2);
        expect(report.counts.billsConverted).toBe(2);
        expect(report.counts.receiptsConverted).toBe(3);
        expect(report.counts.paymentsConverted).toBe(2);
        expect(report.counts.entriesPosted).toBe(14);
        expect(report.postings).toHaveLength(14);

        // The database is byte-for-byte where it was. Not "no new entries" —
        // no change of any kind, which is what a default mode has to be able
        // to promise before anyone will trust it.
        const after = await snapshotLedger(tx);
        expect([...after.entries.entries()]).toEqual([...before.entries.entries()]);
        expect([...after.lines.entries()]).toEqual([...before.lines.entries()]);

        const invoiceA = await tx.invoice.findUniqueOrThrow({ where: { id: fixture.invoiceA } });
        expect(invoiceA.journalEntryId).toBeNull();
      },
      { timeoutMs: 120_000 },
    );
  });

  it('committed: posts the conversion at the original dates, mutates no posted row, reproduces every cash-basis figure, and is a no-op on a second run', async () => {
    await withRollback(
      async (tx) => {
        const fixture = await buildS26(tx);
        const before = await snapshotLedger(tx);

        // What the OLD system reported, month by month — the figures the
        // conversion is forbidden to move.
        expect(await ledgerMonth(tx, '2026-03')).toEqual({
          // receipt A1's revenue portion only
          revenue: '4000.00',
          // payment C1 1,200 + direct marketing 500
          expense: '1700.00',
        });
        expect(await ledgerMonth(tx, '2026-04')).toEqual({
          // A2 6,000 + B1 2,000 + direct deposit 1,500
          revenue: '9500.00',
          // payment D1 only
          expense: '800.00',
        });

        const service = new AccrualMigrationServiceImpl(txAsClient(tx));
        const report = await service.runBackfill({ commit: true });

        expect(report.status).toBe('PASS');
        expect(report.committed).toBe(true);
        expect(report.counts.entriesPosted).toBe(14);

        // ── NO POSTED ROW WAS MUTATED (conflict C-12) ──────────────────
        const after = await snapshotLedger(tx);
        for (const [id, serialized] of before.entries) {
          expect(after.entries.get(id), `journal entry ${id} disappeared or changed`).toBe(
            serialized,
          );
        }
        for (const [id, serialized] of before.lines) {
          expect(after.lines.get(id), `journal line ${id} disappeared or changed`).toBe(serialized);
        }
        // Every old row is still there, and only new rows were added.
        expect(after.entries.size).toBe(before.entries.size + 14);

        // ── The entries carry the batch stamp and the ORIGINAL dates ────
        const batch = await tx.journalEntry.findMany({
          where: { sourceType: 'ACCRUAL_MIGRATION', sourceId: report.batchId },
          orderBy: { referenceNumber: 'asc' },
        });
        expect(batch).toHaveLength(14);
        expect(batch.every((entry) => entry.entryDate < new Date('2026-05-01'))).toBe(true);

        const invoiceIssue = await tx.invoice.findUniqueOrThrow({
          where: { id: fixture.invoiceA },
          include: { journalEntry: { include: { lines: true } } },
        });
        expect(invoiceIssue.journalEntry?.entryDate.toISOString().slice(0, 10)).toBe('2026-03-05');
        // Dr Accounts Receivable 10,500.00 / Cr 4100 6,000.00 /
        // Cr 4200 4,000.00 / Cr VAT Payable 500.00.
        expect(
          invoiceIssue.journalEntry?.lines.map((line) => [
            line.accountId,
            line.debit.toFixed(2),
            line.credit.toFixed(2),
          ]),
        ).toEqual([
          [fixture.accounts.receivable, '10500.00', '0.00'],
          [fixture.accounts.revenue4100, '0.00', '6000.00'],
          [fixture.accounts.revenue4200, '0.00', '4000.00'],
          [fixture.accounts.vat, '0.00', '500.00'],
        ]);

        // ── GATE 1 — the trial balance still balances ───────────────────
        expect(gate(report, 'trial-balance').status).toBe('PASS');
        const totals = await tx.journalLine.aggregate({ _sum: { debit: true, credit: true } });
        expect(totals._sum.debit?.toFixed(2)).toBe(totals._sum.credit?.toFixed(2));

        // ── GATE 2 — cash-basis figures unchanged, hand-computed ────────
        const gate2 = gate(report, 'cash-basis-periods');
        expect(gate2.failures).toEqual([]);
        expect(gate2.status).toBe('PASS');
        expect(gate2.figures).toEqual(
          expect.arrayContaining([
            '2026-03  cash-basis revenue 4000.00 -> 4000.00, expense 1700.00 -> 1700.00 ' +
              '(old ledger said 4000.00 / 1700.00)',
            '2026-04  cash-basis revenue 9500.00 -> 9500.00, expense 800.00 -> 800.00 ' +
              '(old ledger said 9500.00 / 800.00)',
          ]),
        );

        // ...and the ACCRUAL reading genuinely moved, which is the whole
        // point of the conversion: revenue is now recognized at issue and
        // expense when the bill was recorded, not when cash moved.
        expect(await ledgerMonth(tx, '2026-03')).toEqual({
          // invoice A's 10,000 subtotal, recognized on 2026-03-05
          revenue: '10000.00',
          // bill C 3,000 + the untouched direct marketing 500
          expense: '3500.00',
        });
        expect(await ledgerMonth(tx, '2026-04')).toEqual({
          // invoice B 5,000 + the untouched deposit 1,500
          revenue: '6500.00',
          // bill D only
          expense: '800.00',
        });

        // ── GATE 3 — AR and AP, hand-computed ──────────────────────────
        expect(gate(report, 'ar-ap-agreement').status).toBe('PASS');
        // AR: debited 10,500 + 5,000 = 15,500; credited by the three
        // replacements 4,200 + 6,300 + 2,000 = 12,500. Balance 3,000.00 —
        // which is exactly invoice B's unpaid remainder.
        expect((await accountBalance(tx, fixture.accounts.receivable)).toFixed(2)).toBe('3000.00');
        // AP (credit-normal): credited 3,000 + 800 = 3,800; debited by the
        // two replacements 1,200 + 800 = 2,000. Balance 1,800.00 — bill C's
        // unpaid remainder.
        expect((await accountBalance(tx, fixture.accounts.payable)).negated().toFixed(2)).toBe(
          '1800.00',
        );

        // ── Every other balance, hand-computed ─────────────────────────
        // 4100: invoice A's 6,000 + invoice B's 5,000 + the deposit's
        // 1,500. The old receipts' 12,000 of credits and their reversals'
        // 12,000 of debits cancel exactly.
        expect((await accountBalance(tx, fixture.accounts.revenue4100)).negated().toFixed(2)).toBe(
          '12500.00',
        );
        expect((await accountBalance(tx, fixture.accounts.revenue4200)).negated().toFixed(2)).toBe(
          '4000.00',
        );
        // VAT Payable: 500 from invoice A's issue; the old 200 + 300 and
        // their reversals cancel.
        expect((await accountBalance(tx, fixture.accounts.vat)).negated().toFixed(2)).toBe(
          '500.00',
        );
        // 6100 Facilities: bills C and D in full, 3,000 + 800. The old
        // payments' 2,000 and their reversals cancel.
        expect((await accountBalance(tx, fixture.accounts.facilities)).toFixed(2)).toBe('3800.00');
        // Untouched.
        expect((await accountBalance(tx, fixture.accounts.marketing)).toFixed(2)).toBe('500.00');
        // The money location never moved: each pair cancels on the cash
        // side, which is also why Trigger 3 never had cause to object.
        expect((await moneyBalance(tx, fixture.moneyAccountId)).toFixed(2)).toBe('11500.00');

        // ── IDEMPOTENCY — a second run posts nothing ───────────────────
        const second = await service.runBackfill({ commit: true });
        expect(second.status).toBe('PASS');
        expect(second.counts.entriesPosted).toBe(0);
        expect(second.postings).toEqual([]);
        expect(second.counts.invoicesConverted).toBe(0);
        expect(second.counts.invoicesAlreadyPosted).toBe(2);
        expect(second.counts.billsConverted).toBe(0);
        expect(second.counts.billsAlreadyPosted).toBe(2);
        // The receipts' own entries are immutable and still credit revenue,
        // so "already reversed" is what makes the second run a no-op.
        expect(second.counts.receiptsConverted).toBe(0);
        expect(second.counts.receiptsSkippedAlreadyReversed).toBe(3);
        expect(second.counts.paymentsConverted).toBe(0);
        expect(second.counts.paymentsSkippedAlreadyReversed).toBe(2);

        const stillFourteen = await tx.journalEntry.count({
          where: { sourceType: 'ACCRUAL_MIGRATION' },
        });
        expect(stillFourteen).toBe(14);
      },
      { timeoutMs: 180_000 },
    );
  });

  it('rolls the whole migration back when a gate fails, even with --commit', async () => {
    await withRollback(
      async (tx) => {
        const fixture = await buildS26(tx);

        // Manufacture a book the conversion cannot honestly convert: a
        // receipt whose cash-basis entry has ALREADY been reversed by
        // something else (a reconciliation correction, say). The backfill
        // steps around it — `reversalOfEntryId` is unique, so it could not
        // reverse it a second time — and the receipt therefore never
        // credits Accounts Receivable, while the subledger still counts it
        // as paid. Gate 3 must notice and refuse the whole run.
        const orphan = await tx.receipt.findFirstOrThrow({
          where: { invoiceId: fixture.invoiceB },
          include: { journalEntry: { include: { lines: true } } },
        });
        const priorReversal = await insertJournalEntry(tx, {
          entryType: 'REVERSAL',
          entryDate: orphan.receivedDate,
          createdByFounderId: fixture.founderId,
          reason: 'Reconciliation correction, before the conversion',
          reversalOfEntryId: orphan.journalEntryId,
        });
        for (const line of orphan.journalEntry.lines) {
          await insertJournalLine(tx, {
            journalEntryId: priorReversal.id,
            accountId: line.accountId,
            debit: line.credit.toFixed(2),
            credit: line.debit.toFixed(2),
            moneyAccountId: line.moneyAccountId ?? undefined,
          });
        }

        const before = await snapshotLedger(tx);
        const service = new AccrualMigrationServiceImpl(txAsClient(tx));
        const report = await service.runBackfill({ commit: true });

        expect(report.status).toBe('FAIL');
        expect(report.committed).toBe(false);
        expect(gate(report, 'ar-ap-agreement').status).toBe('FAIL');
        expect(gate(report, 'ar-ap-agreement').failures.join(' ')).toContain('Accounts Receivable');
        expect(report.counts.receiptsSkippedAlreadyReversed).toBe(1);

        // Nothing was kept — not the invoice entries, not the bill entries,
        // not the pairs that did post cleanly. All three gates pass or the
        // whole migration rolls back.
        const after = await snapshotLedger(tx);
        expect([...after.entries.entries()]).toEqual([...before.entries.entries()]);
        expect([...after.lines.entries()]).toEqual([...before.lines.entries()]);
        const invoiceA = await tx.invoice.findUniqueOrThrow({ where: { id: fixture.invoiceA } });
        expect(invoiceA.journalEntryId).toBeNull();
      },
      { timeoutMs: 120_000 },
    );
  });
});
