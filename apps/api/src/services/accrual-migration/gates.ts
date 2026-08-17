import { Prisma, type AccountType } from '@prisma/client';
import { computeSystemWideTotals } from '../../verification/balance-utils.js';
import { splitReceiptAmount } from '../client-due-service/due-calculation.js';
import { computeInvoiceSettlement } from '../client-due-service/settlement.js';
import { computeBillSettlement } from '../vendor-due-service/settlement.js';
import {
  applyCashBasisLens,
  movementByPeriod,
  periodKey,
  totalsFor,
  unionOfPeriods,
  type CashMovement,
  type EntryMovement,
} from './cash-basis.js';
import type { GateResult, PeriodTotals } from './types.js';

/**
 * THE THREE VALIDATION GATES (Document 3 §14.3). All must pass or the whole
 * migration rolls back — which is why every function here is a measurement
 * that returns a verdict, never one that decides what to do about it. The
 * service owns the rollback; these own the arithmetic.
 *
 * Every gate is deliberately computed a DIFFERENT way from the thing it is
 * checking (principle A4: verification never trusts the production path to
 * grade its own homework):
 *
 *   Gate 1  re-sums journal_lines from scratch, never a cached balance.
 *   Gate 2  reads the ledger through a lens built here, and compares it to
 *           what the ledger said before the migration ran.
 *   Gate 3  compares a ledger balance against the SUBLEDGER's own
 *           independent due calculation — two computations that share no
 *           code at all, which is the whole point of the gate.
 */

/** Provenance stamp on every entry the conversion posts (Document 3
 * §14.3). Named once, here, so the CLI, the service and the gates can
 * never drift apart on the spelling. */
export const ACCRUAL_MIGRATION_SOURCE_TYPE = 'ACCRUAL_MIGRATION';

type QueryClient = Prisma.TransactionClient;

function taka(amount: Prisma.Decimal): string {
  return amount.toFixed(2);
}

// ── Gate 1 — the trial balance still balances ────────────────────────────

export interface TrialBalanceTotals {
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
}

export async function readTrialBalance(tx: QueryClient): Promise<TrialBalanceTotals> {
  return computeSystemWideTotals(tx);
}

/**
 * INV-03, asserted on both sides of the conversion. Checking it BEFORE is
 * not ceremony: a book that was already out of balance would make every
 * "after" figure meaningless, and the migration must say so rather than
 * inherit the blame for it.
 */
export function runTrialBalanceGate(
  before: TrialBalanceTotals,
  after: TrialBalanceTotals,
): GateResult {
  const failures: string[] = [];
  if (!before.totalDebit.equals(before.totalCredit)) {
    failures.push(
      `Before the migration the ledger was ALREADY out of balance: ` +
        `debits ${taka(before.totalDebit)} vs credits ${taka(before.totalCredit)}`,
    );
  }
  if (!after.totalDebit.equals(after.totalCredit)) {
    failures.push(
      `After the migration debits ${taka(after.totalDebit)} != credits ${taka(after.totalCredit)}`,
    );
  }

  return {
    id: 'trial-balance',
    name: 'The trial balance still balances',
    status: failures.length === 0 ? 'PASS' : 'FAIL',
    figures: [
      `before: debits ${taka(before.totalDebit)} = credits ${taka(before.totalCredit)}`,
      `after:  debits ${taka(after.totalDebit)} = credits ${taka(after.totalCredit)}`,
      `the migration added ${taka(after.totalDebit.minus(before.totalDebit))} of debits ` +
        `and ${taka(after.totalCredit.minus(before.totalCredit))} of credits`,
    ],
    failures,
  };
}

// ── Gate 2 — cash-basis revenue and expense per period are unchanged ─────

export interface CashBasisSnapshot {
  /** Straight from the ledger, no lens: what the books themselves report
   * for each month. Before the conversion this IS the old system's P&L,
   * because the old system was cash basis. */
  ledger: Map<string, PeriodTotals>;
  /** The same book read through the cash-basis lens. */
  cashBasis: Map<string, PeriodTotals>;
  /** Months that already carried accrual recognition (an invoice-issue or
   * bill-record entry) when this snapshot was taken. See
   * `runCashBasisGate` for what they exclude. */
  accrualPeriods: Set<string>;
}

/** The chart of accounts, id → type. Small, read once, and needed by every
 * in-memory movement computation below. */
export async function readAccountTypes(tx: QueryClient): Promise<Map<string, AccountType>> {
  const accounts = await tx.account.findMany({ select: { id: true, type: true } });
  return new Map(accounts.map((account) => [account.id, account.type]));
}

/** Every revenue/expense movement in the whole ledger, by month, computed
 * in the database rather than by pulling every journal line into memory —
 * this runs against a production book, not a fixture. */
async function readLedgerTotalsByPeriod(tx: QueryClient): Promise<Map<string, PeriodTotals>> {
  const rows = await tx.$queryRaw<
    { period: string; account_type: string; debit: string; credit: string }[]
  >`
    SELECT to_char(je.entry_date, 'YYYY-MM')       AS period,
           a.type::text                            AS account_type,
           COALESCE(SUM(jl.debit), 0)::text        AS debit,
           COALESCE(SUM(jl.credit), 0)::text       AS credit
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      JOIN accounts a        ON a.id  = jl.account_id
     WHERE a.type IN ('REVENUE', 'EXPENSE')
     GROUP BY 1, 2
  `;

  const totals = new Map<string, PeriodTotals>();
  for (const row of rows) {
    const debit = new Prisma.Decimal(row.debit);
    const credit = new Prisma.Decimal(row.credit);
    const current = totals.get(row.period) ?? {
      revenue: new Prisma.Decimal(0),
      expense: new Prisma.Decimal(0),
    };
    totals.set(row.period, {
      revenue:
        row.account_type === 'REVENUE'
          ? current.revenue.plus(credit.minus(debit))
          : current.revenue,
      expense:
        row.account_type === 'EXPENSE'
          ? current.expense.plus(debit.minus(credit))
          : current.expense,
    });
  }
  return totals;
}

/** Prisma builds one `IN (...)` per call; a book with tens of thousands of
 * subledger rows would otherwise produce a single unbounded statement. */
const ID_CHUNK = 1000;

async function readEntriesWithLines(tx: QueryClient, ids: string[]): Promise<EntryMovement[]> {
  const entries: EntryMovement[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const rows = await tx.journalEntry.findMany({
      where: { id: { in: ids.slice(i, i + ID_CHUNK) } },
      select: {
        entryDate: true,
        lines: { select: { accountId: true, debit: true, credit: true } },
      },
    });
    entries.push(...rows);
  }
  return entries;
}

/**
 * Everything the cash-basis lens takes back OUT of the ledger: every entry
 * a subledger document points at (invoice issue, bill record, receipt and
 * payment settlements, credit notes) plus everything this conversion
 * posted. What remains is exactly the revenue and expense recognized by
 * paths that were always cash-timed and that the conversion never touched.
 */
async function readAccrualOnlyEntries(tx: QueryClient): Promise<EntryMovement[]> {
  const [invoices, bills, receipts, payments, creditNotes, migrationEntries] = await Promise.all([
    tx.invoice.findMany({
      where: { journalEntryId: { not: null } },
      select: { journalEntryId: true },
    }),
    tx.bill.findMany({
      where: { journalEntryId: { not: null } },
      select: { journalEntryId: true },
    }),
    tx.receipt.findMany({ select: { journalEntryId: true } }),
    tx.payment.findMany({ select: { journalEntryId: true } }),
    tx.creditNote.findMany({ select: { journalEntryId: true } }),
    tx.journalEntry.findMany({
      where: { sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE },
      select: { id: true },
    }),
  ]);

  const ids = new Set<string>();
  for (const row of [...invoices, ...bills]) {
    if (row.journalEntryId) ids.add(row.journalEntryId);
  }
  for (const row of [...receipts, ...payments, ...creditNotes]) {
    ids.add(row.journalEntryId);
  }
  for (const row of migrationEntries) {
    ids.add(row.id);
  }

  return readEntriesWithLines(tx, [...ids]);
}

/** Months in which accrual recognition already exists. Read from the
 * invoice/bill issue entries only — a receipt settlement recognizes
 * nothing, so it never makes a month "accrual". */
async function readAccrualPeriods(tx: QueryClient): Promise<Set<string>> {
  const [invoices, bills] = await Promise.all([
    tx.invoice.findMany({
      where: { journalEntryId: { not: null } },
      select: { journalEntry: { select: { entryDate: true } } },
    }),
    tx.bill.findMany({
      where: { journalEntryId: { not: null } },
      select: { journalEntry: { select: { entryDate: true } } },
    }),
  ]);

  const periods = new Set<string>();
  for (const row of [...invoices, ...bills]) {
    if (row.journalEntry) periods.add(periodKey(row.journalEntry.entryDate));
  }
  return periods;
}

/**
 * The cash-timed figures the lens adds back.
 *
 * Revenue uses the invoice's own subtotal/VAT ratio through
 * `splitReceiptAmount` — the SAME function the old cash-basis
 * `recordReceipt` used, deliberately, so the gate asserts the figure is
 * unchanged rather than that two roundings agree. Expense is the payment's
 * full amount: bills carry no VAT in this build (founder decision
 * 2026-07-23), so nothing has to be split off.
 *
 * Both are dated by the ENTRY's `entryDate` rather than the subledger row's
 * own `receivedDate`/`paidDate`. The two are the same by construction, and
 * anchoring to the entry is what makes these figures comparable to a ledger
 * total that is itself grouped by `entry_date`.
 */
async function readCashSettlements(
  tx: QueryClient,
): Promise<{ receiptRevenue: CashMovement[]; paymentExpense: CashMovement[] }> {
  const [receipts, payments] = await Promise.all([
    tx.receipt.findMany({
      select: { amount: true, invoice: true, journalEntry: { select: { entryDate: true } } },
    }),
    tx.payment.findMany({
      select: { amount: true, journalEntry: { select: { entryDate: true } } },
    }),
  ]);

  return {
    receiptRevenue: receipts.map((receipt) => ({
      period: periodKey(receipt.journalEntry.entryDate),
      amount: splitReceiptAmount(receipt.amount, receipt.invoice).revenuePortion,
    })),
    paymentExpense: payments.map((payment) => ({
      period: periodKey(payment.journalEntry.entryDate),
      amount: payment.amount,
    })),
  };
}

export async function readCashBasisSnapshot(
  tx: QueryClient,
  accountTypeById: ReadonlyMap<string, AccountType>,
): Promise<CashBasisSnapshot> {
  const [ledger, accrualOnly, settlements, accrualPeriods] = await Promise.all([
    readLedgerTotalsByPeriod(tx),
    readAccrualOnlyEntries(tx),
    readCashSettlements(tx),
    readAccrualPeriods(tx),
  ]);

  return {
    ledger,
    cashBasis: applyCashBasisLens(
      ledger,
      movementByPeriod(accrualOnly, accountTypeById),
      settlements.receiptRevenue,
      settlements.paymentExpense,
    ),
    accrualPeriods,
  };
}

/**
 * Gate 2, and it makes two distinct claims — both reported, both required.
 *
 *   (a) THE CONVERSION MOVED NOTHING. The cash-basis reading of every
 *       month is identical before and after. This holds on any book,
 *       including one that is already partly accrual, because the same
 *       lens is applied to both readings.
 *
 *   (b) THE LENS REPRODUCES THE OLD SYSTEM EXACTLY. For every month that
 *       carried NO accrual recognition before the migration — i.e. every
 *       genuinely cash-basis month, which on a book being converted is all
 *       of them — the cash-basis reading equals what the ledger itself
 *       reported before the migration ran. This is the claim Document
 *       3 §14.3 actually makes ("cash-basis reporting must reproduce
 *       exactly what the old system said"), and it is checked only where
 *       it is defined: a month that already contained an invoice-issue
 *       entry was never cash basis, so there is no "what the old system
 *       said" to reproduce for it.
 *
 * (b) is the check with teeth. It is what catches a receipt whose revenue
 * portion the lens splits differently from how the old `recordReceipt`
 * split it — a cent of drift in either direction fails here.
 */
export function runCashBasisGate(before: CashBasisSnapshot, after: CashBasisSnapshot): GateResult {
  const failures: string[] = [];
  const figures: string[] = [];

  const periods = unionOfPeriods(before.ledger, before.cashBasis, after.ledger, after.cashBasis);

  if (periods.length === 0) {
    figures.push('no historical period carries any revenue or expense — nothing to compare');
  }

  for (const period of periods) {
    const cashBefore = totalsFor(before.cashBasis, period);
    const cashAfter = totalsFor(after.cashBasis, period);
    const ledgerBefore = totalsFor(before.ledger, period);
    const native = !before.accrualPeriods.has(period);

    figures.push(
      `${period}  cash-basis revenue ${taka(cashBefore.revenue)} -> ${taka(cashAfter.revenue)}, ` +
        `expense ${taka(cashBefore.expense)} -> ${taka(cashAfter.expense)}` +
        (native
          ? ` (old ledger said ${taka(ledgerBefore.revenue)} / ${taka(ledgerBefore.expense)})`
          : ' (already accrual)'),
    );

    if (!cashBefore.revenue.equals(cashAfter.revenue)) {
      failures.push(
        `${period}: cash-basis revenue moved from ${taka(cashBefore.revenue)} to ${taka(cashAfter.revenue)}`,
      );
    }
    if (!cashBefore.expense.equals(cashAfter.expense)) {
      failures.push(
        `${period}: cash-basis expense moved from ${taka(cashBefore.expense)} to ${taka(cashAfter.expense)}`,
      );
    }

    if (native) {
      if (!ledgerBefore.revenue.equals(cashAfter.revenue)) {
        failures.push(
          `${period}: the old ledger reported revenue ${taka(ledgerBefore.revenue)} but the ` +
            `cash-basis view of the converted books reports ${taka(cashAfter.revenue)}`,
        );
      }
      if (!ledgerBefore.expense.equals(cashAfter.expense)) {
        failures.push(
          `${period}: the old ledger reported expense ${taka(ledgerBefore.expense)} but the ` +
            `cash-basis view of the converted books reports ${taka(cashAfter.expense)}`,
        );
      }
    }
  }

  return {
    id: 'cash-basis-periods',
    name: 'Cash-basis revenue and expense are unchanged for every historical period',
    status: failures.length === 0 ? 'PASS' : 'FAIL',
    figures,
    failures,
  };
}

// ── Gate 3 — AR and AP agree with the application-side due calculation ───

/** Debit-minus-credit over one account — the natural balance of Accounts
 * Receivable, and the negation of Accounts Payable's. Re-derived straight
 * from journal_lines; never Balance Engine. */
async function ledgerBalance(tx: QueryClient, accountId: string): Promise<Prisma.Decimal> {
  const { _sum } = await tx.journalLine.aggregate({
    where: { accountId },
    _sum: { debit: true, credit: true },
  });
  return (_sum.debit ?? new Prisma.Decimal(0)).minus(_sum.credit ?? new Prisma.Decimal(0));
}

/**
 * Two computations, arrived at differently, must agree.
 *
 * The ledger side is a sum over journal lines. The application side is
 * `computeInvoiceSettlement` / `computeBillSettlement` — the SAME functions
 * the Client Due and Vendor Due reports use, which know nothing about the
 * ledger at all: they work from subtotals, VAT, receipts, allocations and
 * credit notes. If the backfill posted an invoice for the wrong amount, or
 * missed one, or settled a receipt twice, these two numbers part company.
 *
 * Archived documents are INCLUDED on both sides. An archived invoice with
 * an unpaid balance still sits in Accounts Receivable — archiving is a
 * listing decision, not a write-off (that is what a credit note is for) —
 * so excluding them would compare a partial subledger against a complete
 * ledger.
 */
export async function runArApGate(
  tx: QueryClient,
  receivableAccountId: string,
  payableAccountId: string,
): Promise<GateResult> {
  const [invoices, bills, arLedger, apLedgerSigned] = await Promise.all([
    tx.invoice.findMany({
      include: {
        receipts: { include: { allocations: true } },
        // Matches SETTLEMENT_INCLUDE in invoice.repository.ts — the receipt
        // carries the allocation's business date, which
        // `computeInvoiceSettlement` needs to be able to filter by.
        receiptAllocations: { include: { receipt: true } },
        creditNotes: true,
      },
    }),
    tx.bill.findMany({
      include: {
        payments: { include: { allocations: true } },
        // Matches SETTLEMENT_INCLUDE in bill.repository.ts — see the note
        // there on why the allocation needs its payment.
        paymentAllocations: { include: { payment: true } },
        // FR-87 — the AP subledger total below is wrong without them: a
        // credited bill owes less, and this gate compares the subledger
        // against the ledger's own AP balance.
        vendorCreditNotes: true,
      },
    }),
    ledgerBalance(tx, receivableAccountId),
    ledgerBalance(tx, payableAccountId),
  ]);

  const asOf = new Date();
  const arSubledger = invoices.reduce(
    (sum, invoice) => sum.plus(computeInvoiceSettlement(invoice, asOf).outstandingAmount),
    new Prisma.Decimal(0),
  );
  const apSubledger = bills.reduce(
    (sum, bill) => sum.plus(computeBillSettlement(bill, asOf).outstandingAmount),
    new Prisma.Decimal(0),
  );
  // Accounts Payable is credit-normal, so its natural balance is the
  // negation of the debit-minus-credit figure above.
  const apLedger = apLedgerSigned.negated();

  const failures: string[] = [];
  if (!arLedger.equals(arSubledger)) {
    failures.push(
      `Accounts Receivable: the ledger holds ${taka(arLedger)} but the ${invoices.length} ` +
        `invoice(s) in the subledger add up to ${taka(arSubledger)} ` +
        `(difference ${taka(arLedger.minus(arSubledger))})`,
    );
  }
  if (!apLedger.equals(apSubledger)) {
    failures.push(
      `Accounts Payable: the ledger holds ${taka(apLedger)} but the ${bills.length} ` +
        `bill(s) in the subledger add up to ${taka(apSubledger)} ` +
        `(difference ${taka(apLedger.minus(apSubledger))})`,
    );
  }

  return {
    id: 'ar-ap-agreement',
    name: 'Accounts Receivable and Payable agree with the application-side due calculation',
    status: failures.length === 0 ? 'PASS' : 'FAIL',
    figures: [
      `Accounts Receivable: ledger ${taka(arLedger)}, subledger ${taka(arSubledger)} ` +
        `across ${invoices.length} invoice(s)`,
      `Accounts Payable:    ledger ${taka(apLedger)}, subledger ${taka(apSubledger)} ` +
        `across ${bills.length} bill(s)`,
    ],
    failures,
  };
}
