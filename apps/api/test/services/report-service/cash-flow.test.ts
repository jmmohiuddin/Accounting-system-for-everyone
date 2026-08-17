import { Prisma, type JournalEntryType } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { toCashFlowStatementDto } from '../../../src/api-contracts/report.js';
import { eventBus } from '../../../src/events/event-bus.js';
import { generateId } from '../../../src/lib/id.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { ReportServiceImpl } from '../../../src/services/report-service/report.service.js';
import type { CashFlowSection } from '../../../src/services/report-service/cash-flow/types.js';
import {
  checkDeferredConstraintsNow,
  createTestMoneyAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * THE SCENARIO TEST FOR THE CASH FLOW STATEMENT (rule R-07: no report ships
 * without a scenario test with hand-computed expected figures).
 *
 * Every figure below was worked out by hand, in this comment, before any of
 * it was run. Nothing here asserts that the code agrees with itself.
 *
 * ── WHY THIS BOOK, AND NOT A SIMPLER ONE ───────────────────────────────
 *
 * It is built to contain one instance of each thing that can go wrong on a
 * cash flow statement, and each is called out where it is posted:
 *
 *   · a COMPOUND cash entry with a deduction on it, which is the case
 *     TRD §5.8's apportionment rule exists for and the case a magnitude-
 *     weighted apportionment gets wrong;
 *   · a TRANSFER between two money locations, which moves cash and is not a
 *     cash flow;
 *   · a NON-CASH entry (a bill accrued) that must appear on the indirect
 *     presentation as working capital and on the direct presentation not at
 *     all;
 *   · DEPRECIATION and its accumulated-depreciation counterpart, the
 *     double-count the schema comments warn about;
 *   · an UNCLASSIFIED counter-account, which must be reported rather than
 *     dropped;
 *   · movement in all three sections, in both directions.
 *
 * ── THE BOOKS ──────────────────────────────────────────────────────────
 *
 * JULY 2027 — before the period, so it sets BEGINNING CASH and nothing else
 *   07-10  Owner capital in       Dr 1100 Bank 300,000  Cr 3100  300,000
 *
 * AUGUST 2027 — the reporting period
 *   08-02  Cash sale, discounted  Dr 1100 Bank  95,000
 *          [COMPOUND]             Dr 4900 Disc.  5,000  Cr 4100  100,000
 *   08-04  Invoice on credit      Dr 1200 AR    40,000  Cr 4100   40,000
 *          [NO CASH]
 *   08-06  Rent paid              Dr 6100       18,000  Cr 1100   18,000
 *   08-08  Vendor bill accrued    Dr 6400       12,000  Cr 2100   12,000
 *          [NO CASH]
 *   08-10  Equipment bought       Dr 1500       80,000  Cr 1100   80,000
 *   08-12  Loan drawn down        Dr 1100 Bank  60,000  Cr 2500   60,000
 *   08-14  Bank → cash box        Dr 1150 Cash  10,000  Cr 1100   10,000
 *          [TRANSFER]
 *   08-16  Depreciation           Dr 6700        6,000  Cr 1550    6,000
 *          [NO CASH, ADJUSTING]
 *   08-18  Customer part-pays     Dr 1100 Bank  25,000  Cr 1200   25,000
 *   08-20  Owner takes out        Dr 3100       15,000  Cr 1100   15,000
 *   08-22  Money in, unexplained  Dr 1100 Bank   7,000  Cr 3800    7,000
 *          [UNCLASSIFIED]
 *
 * Every account is the seeded one, including `1550 Accumulated
 * Depreciation` — and it matters that this test does NOT create its own.
 * The seeded 1550 is classified INVESTING, which is exactly the chart the
 * double-count lives in: a statement that read that classification would put
 * the 6,000 depreciation charge in the investing section AND add it back to
 * operating, and would report 6,000 of movement that never happened. See
 * `NON_CASH_COUNTERPART_ROLES` in `cash-flow/indirect.ts` and the test below
 * that names it.
 *
 * ── CASH, COUNTED DIRECTLY FROM THE TWO LOCATIONS ──────────────────────
 *
 *   Bank at 31 Jul                                            = 300,000
 *   Bank in Aug  +95,000 −18,000 −80,000 +60,000 −10,000
 *                +25,000 −15,000 +7,000                       =  64,000
 *   Cash box in Aug                                +10,000    =  10,000
 *   BEGINNING CASH 300,000 · CHANGE 74,000 · ENDING CASH        374,000
 *
 * ── DIRECT PRESENTATION, BY HAND ───────────────────────────────────────
 *
 * Only entries that touched cash count, and within them only the non-cash
 * legs, each at its own `credit − debit`:
 *
 *   OPERATING   4100 Sales revenue            +100,000   (08-02 only)
 *               4900 Sales discounts            −5,000
 *               6100 Facilities                −18,000
 *               1200 Accounts receivable       +25,000   (08-18)
 *                                              ────────
 *                                              +102,000
 *   INVESTING   1500 Equipment                 −80,000
 *   FINANCING   2500 Notes payable             +60,000
 *               3100 Owner capital             −15,000
 *                                              ────────
 *                                               +45,000
 *   UNCLASSIFIED 3800 Opening balance suspense  +7,000
 *   NET CHANGE IN CASH                          +74,000
 *
 * 08-04, 08-08 and 08-16 touched no cash and appear nowhere. 08-14 has cash
 * on both legs and no non-cash leg, so it contributes zero — a transfer is
 * not a cash flow.
 *
 * ── INDIRECT PRESENTATION, BY HAND ─────────────────────────────────────
 *
 * A different traversal entirely: account movements for the period, never a
 * journal line.
 *
 *   Revenue 4100  100,000 + 40,000                        = +140,000
 *   less 4900 sales discounts                             =   −5,000
 *   less 6100 facilities                                  =  −18,000
 *   less 6400 professional                                =  −12,000
 *   less 6700 depreciation                                =   −6,000
 *   NET INCOME                                              +99,000
 *
 *   Add back depreciation (moved no cash)                   +6,000
 *   Working capital:
 *     1200 AR up 15,000 (40,000 invoiced, 25,000 collected) −15,000
 *     2100 AP up 12,000                                    +12,000
 *   NET CASH FROM OPERATING                                +102,000
 *
 *   INVESTING   1500 Equipment up 80,000                   −80,000
 *   FINANCING   2500 Notes payable up 60,000               +60,000
 *               3100 Owner capital down 15,000             −15,000
 *                                                          +45,000
 *   UNCLASSIFIED  6700 depreciation −6,000
 *                 1550 accumulated depreciation +6,000
 *                 3800 suspense +7,000                      +7,000
 *   NET CHANGE IN CASH                                     +74,000
 *
 * The two presentations agree section by section, which is more than
 * TR-RPT-01 requires (it requires only the net change) and is what a book
 * with no non-cash investing or financing transaction should produce. The
 * depreciation pair cancelling inside UNCLASSIFIED — −6,000 against +6,000
 * — is the double-count the schema comments warn about, not happening.
 */

const JULY_START = new Date('2027-07-01T00:00:00.000Z');
const JULY_END = new Date('2027-07-31T23:59:59.999Z');
const AUGUST_START = new Date('2027-08-01T00:00:00.000Z');
const AUGUST_END = new Date('2027-08-31T23:59:59.999Z');

interface LineInput {
  code: string;
  debit?: string;
  credit?: string;
  /** Which money location the taka physically moved in or out of. */
  location?: 'BANK' | 'CASH_BOX';
  founderId?: string;
}

async function buildBooks(tx: Prisma.TransactionClient) {
  const { maruf } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx, { type: 'BANK', name: 'Cash Flow Test Bank' });
  const cashBox = await createTestMoneyAccount(tx, { type: 'CASH', name: 'Cash Flow Test Box' });
  const repos = txRepositories(tx);

  const codeToId = new Map<string, string>();
  async function accountId(code: string): Promise<string> {
    const cached = codeToId.get(code);
    if (cached) return cached;
    const account = await tx.account.findUniqueOrThrow({ where: { code } });
    codeToId.set(code, account.id);
    return account.id;
  }

  async function post(params: {
    date: string;
    entryType: JournalEntryType;
    isAdjusting?: boolean;
    lines: LineInput[];
  }): Promise<void> {
    const entry = await tx.journalEntry.create({
      data: {
        id: generateId(),
        entryType: params.entryType,
        entryDate: new Date(params.date),
        createdByFounderId: maruf.id,
        isAdjusting: params.isAdjusting ?? false,
      },
    });
    for (const line of params.lines) {
      await tx.journalLine.create({
        data: {
          id: generateId(),
          journalEntryId: entry.id,
          accountId: await accountId(line.code),
          debit: line.debit ?? '0',
          credit: line.credit ?? '0',
          ...(line.location
            ? { moneyAccountId: line.location === 'BANK' ? bank.id : cashBox.id }
            : {}),
          ...(line.founderId ? { founderId: line.founderId } : {}),
        },
      });
    }
  }

  // ── July: beginning cash, and nothing that belongs in the period ──
  await post({
    date: '2027-07-10',
    entryType: 'CAPITAL_CONTRIBUTION',
    lines: [
      { code: '1100', debit: '300000', location: 'BANK' },
      { code: '3100', credit: '300000', founderId: maruf.id },
    ],
  });

  // ── August ──
  // COMPOUND. Three legs, two of them non-cash and pointing opposite ways.
  await post({
    date: '2027-08-02',
    entryType: 'REVENUE',
    lines: [
      { code: '1100', debit: '95000', location: 'BANK' },
      { code: '4900', debit: '5000' },
      { code: '4100', credit: '100000' },
    ],
  });
  // NO CASH. Revenue earned, money not received — the gap between profit
  // and cash this statement exists to explain.
  await post({
    date: '2027-08-04',
    entryType: 'REVENUE',
    lines: [
      { code: '1200', debit: '40000' },
      { code: '4100', credit: '40000' },
    ],
  });
  await post({
    date: '2027-08-06',
    entryType: 'EXPENSE',
    lines: [
      { code: '6100', debit: '18000' },
      { code: '1100', credit: '18000', location: 'BANK' },
    ],
  });
  // NO CASH. A cost incurred and not yet paid.
  await post({
    date: '2027-08-08',
    entryType: 'EXPENSE',
    lines: [
      { code: '6400', debit: '12000' },
      { code: '2100', credit: '12000' },
    ],
  });
  await post({
    date: '2027-08-10',
    entryType: 'ASSET_CONVERSION',
    lines: [
      { code: '1500', debit: '80000' },
      { code: '1100', credit: '80000', location: 'BANK' },
    ],
  });
  await post({
    date: '2027-08-12',
    entryType: 'FOUNDER_LOAN',
    lines: [
      { code: '1100', debit: '60000', location: 'BANK' },
      { code: '2500', credit: '60000' },
    ],
  });
  // TRANSFER. Cash on both legs, no non-cash leg at all.
  await post({
    date: '2027-08-14',
    entryType: 'TRANSFER',
    lines: [
      { code: '1150', debit: '10000', location: 'CASH_BOX' },
      { code: '1100', credit: '10000', location: 'BANK' },
    ],
  });
  // NO CASH, and the archetypal non-cash charge.
  await post({
    date: '2027-08-16',
    entryType: 'EXPENSE',
    isAdjusting: true,
    lines: [
      { code: '6700', debit: '6000' },
      { code: '1550', credit: '6000' },
    ],
  });
  await post({
    date: '2027-08-18',
    entryType: 'REVENUE',
    lines: [
      { code: '1100', debit: '25000', location: 'BANK' },
      { code: '1200', credit: '25000' },
    ],
  });
  await post({
    date: '2027-08-20',
    entryType: 'CAPITAL_RETURN',
    lines: [
      { code: '3100', debit: '15000', founderId: maruf.id },
      { code: '1100', credit: '15000', location: 'BANK' },
    ],
  });
  // UNCLASSIFIED. 3800 Opening Balance Suspense carries no `cashFlowClass`
  // by design — it is a plug, not an activity — so the money it faces
  // cannot be placed in a section and must be reported rather than dropped.
  await post({
    date: '2027-08-22',
    entryType: 'OPENING_BALANCE',
    lines: [
      { code: '1100', debit: '7000', location: 'BANK' },
      { code: '3800', credit: '7000' },
    ],
  });

  await checkDeferredConstraintsNow(tx);

  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  const reports = new ReportServiceImpl(
    repos.accounts,
    repos.accountResolver,
    repos.founders,
    repos.reports,
    balances,
    eventBus,
    repos.journalLines,
  );

  return { reports, maruf, bank, cashBox };
}

const AUGUST = { startDate: AUGUST_START, endDate: AUGUST_END };

function amount(figure: { amount: Prisma.Decimal }): string {
  return figure.amount.toFixed(2);
}

function line(section: CashFlowSection, code: string) {
  return section.lines.find((row) => row.accountCode === code);
}

describe.runIf(dbAvailable)('Cash Flow Statement — full scenario (FR-154)', () => {
  it('the direct presentation reports the money that moved, by category', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const report = await reports.getCashFlowStatement(AUGUST);
      const { direct } = report;

      expect(amount(direct.operating.total)).toBe('102000.00');
      expect(amount(line(direct.operating, '4100')!.figure)).toBe('100000.00');
      // The deduction on the compound entry keeps its sign. A magnitude-
      // weighted apportionment would report this as a RECEIPT of 5,000.
      expect(amount(line(direct.operating, '4900')!.figure)).toBe('-5000.00');
      expect(amount(line(direct.operating, '6100')!.figure)).toBe('-18000.00');
      expect(amount(line(direct.operating, '1200')!.figure)).toBe('25000.00');

      expect(amount(direct.investing.total)).toBe('-80000.00');
      expect(amount(direct.financing.total)).toBe('45000.00');
      expect(amount(direct.netChangeInCash)).toBe('74000.00');
    });
  });

  it('leaves the non-cash entries off the direct presentation entirely', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const { direct } = await reports.getCashFlowStatement(AUGUST);
      const everyLine = [
        ...direct.operating.lines,
        ...direct.investing.lines,
        ...direct.financing.lines,
        ...direct.unclassified.lines,
      ];
      const codes = everyLine.map((row) => row.accountCode);

      // The accrued bill: a cost that reached no cash account this period.
      expect(codes).not.toContain('6400');
      expect(codes).not.toContain('2100');
      // Depreciation and its counterpart: no money moved either way.
      expect(codes).not.toContain('6700');
      expect(codes).not.toContain('1550');
      // The revenue invoiced on credit IS represented — but only through the
      // 25,000 actually collected, on the receivable's own line.
      expect(amount(line(direct.operating, '1200')!.figure)).toBe('25000.00');
    });
  });

  it('treats a transfer between two money locations as no cash flow at all', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const { direct } = await reports.getCashFlowStatement(AUGUST);
      const codes = [
        ...direct.operating.lines,
        ...direct.investing.lines,
        ...direct.financing.lines,
        ...direct.unclassified.lines,
      ].map((row) => row.accountCode);

      // 10,000 left the bank and arrived in the cash box. Total cash did not
      // change, and neither cash account appears as a line.
      expect(codes).not.toContain('1100');
      expect(codes).not.toContain('1150');
      expect(amount(direct.netChangeInCash)).toBe('74000.00');
    });
  });

  it('reports cash it cannot classify rather than dropping it', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const { direct } = await reports.getCashFlowStatement(AUGUST);

      expect(amount(direct.unclassified.total)).toBe('7000.00');
      expect(line(direct.unclassified, '3800')).toBeDefined();
      expect(direct.unclassified.note).toMatch(/moved, and the accounts it moved against/);
      // The point of not dropping it: the sections still add up to the money.
      expect(amount(direct.netChangeInCash)).toBe('74000.00');
    });
  });

  it('the indirect presentation walks back from profit and lands on the same figure', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const { indirect } = await reports.getCashFlowStatement(AUGUST);

      expect(amount(indirect.netIncome)).toBe('99000.00');
      // Depreciation added back — the charge reduced profit and moved no
      // money.
      expect(amount(indirect.nonCashAdjustments.total)).toBe('6000.00');
      expect(amount(line(indirect.nonCashAdjustments, '6700')!.figure)).toBe('6000.00');
      // Working capital: the receivable grew by 15,000 net and consumed
      // cash; the payable grew by 12,000 and released it.
      expect(amount(line(indirect.workingCapitalChanges, '1200')!.figure)).toBe('-15000.00');
      expect(amount(line(indirect.workingCapitalChanges, '2100')!.figure)).toBe('12000.00');
      expect(amount(indirect.workingCapitalChanges.total)).toBe('-3000.00');

      expect(amount(indirect.operatingTotal)).toBe('102000.00');
      expect(amount(indirect.investing.total)).toBe('-80000.00');
      expect(amount(indirect.financing.total)).toBe('45000.00');
      expect(amount(indirect.unclassified.total)).toBe('7000.00');
      expect(amount(indirect.netChangeInCash)).toBe('74000.00');
    });
  });

  it('nets the depreciation add-back against its counterpart instead of counting it twice', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const { indirect } = await reports.getCashFlowStatement(AUGUST);

      // The two halves of the depreciation entry, both present, cancelling —
      // the charge added back to operating and its counterpart held out of
      // the sections beside it.
      //
      // 1550 is classified INVESTING in the seeded chart, and this test
      // deliberately does not override that. Reading that classification
      // would put +6,000 in the investing section on top of the +6,000
      // added back to operating, and the statement would report 6,000 of
      // movement in cash that never happened. `NON_CASH_COUNTERPART_ROLES`
      // is what stops it, and it is keyed on the ROLE rather than on the
      // absence of a classification — precisely because the classification
      // is not absent here.
      expect(amount(line(indirect.unclassified, '6700')!.figure)).toBe('-6000.00');
      expect(amount(line(indirect.unclassified, '1550')!.figure)).toBe('6000.00');
      expect(line(indirect.investing, '1550')).toBeUndefined();
      expect(amount(line(indirect.unclassified, '3800')!.figure)).toBe('7000.00');
      expect(amount(indirect.unclassified.total)).toBe('7000.00');
    });
  });

  it('TR-RPT-01: the two presentations agree, and say so', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const report = await reports.getCashFlowStatement(AUGUST);

      expect(report.presentationsAgree.agrees).toBe(true);
      expect(report.presentationsAgree.difference.toFixed(2)).toBe('0.00');
      expect(report.presentationsAgree.verdict).toMatch(/derived separately/);

      // Section by section as well, which is stronger than TR-RPT-01 asks
      // and is what a book with no non-cash investing or financing
      // transaction must produce.
      for (const row of report.comparison) {
        expect(`${row.label}: ${row.difference.amount.toFixed(2)}`).toBe(`${row.label}: 0.00`);
      }
    });
  });

  it('TR-RPT-02: beginning plus change equals ending, and ending equals the money locations', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const report = await reports.getCashFlowStatement(AUGUST);

      expect(amount(report.beginningCash)).toBe('300000.00');
      expect(amount(report.endingCash)).toBe('374000.00');
      expect(report.movementTieOut.agrees).toBe(true);
      expect(report.endingCashTieOut.agrees).toBe(true);
      expect(report.endingCashTieOut.right.toFixed(2)).toBe('374000.00');
    });
  });

  it("agrees with the Balance Sheet's own cash at the same date", async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const [cashFlow, balanceSheet] = await Promise.all([
        reports.getCashFlowStatement(AUGUST),
        reports.getBalanceSheet({ asOf: AUGUST_END }),
      ]);

      // INV-10's three legs, seen from the reports: the Cash Flow
      // Statement's ending cash, the Balance Sheet's cash line and the sum
      // of the money locations. The Balance Sheet asserts the second against
      // the third; this asserts the first against both.
      expect(cashFlow.endingCash.amount.toFixed(2)).toBe(balanceSheet.cashTieOut.left.toFixed(2));
      expect(cashFlow.endingCashTieOut.right.toFixed(2)).toBe(
        balanceSheet.cashTieOut.right.toFixed(2),
      );
      expect(balanceSheet.cashTieOut.agrees).toBe(true);
    });
  });

  it('carries a comparative period without losing either column', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const report = await reports.getCashFlowStatement({
        ...AUGUST,
        comparativeStartDate: JULY_START,
        comparativeEndDate: JULY_END,
      });

      // July held one entry: 300,000 of owner capital in. Financing only.
      expect(report.direct.financing.total.comparativeAmount?.toFixed(2)).toBe('300000.00');
      expect(report.direct.operating.total.comparativeAmount?.toFixed(2)).toBe('0.00');
      expect(report.direct.netChangeInCash.comparativeAmount?.toFixed(2)).toBe('300000.00');
      expect(report.indirect.netChangeInCash.comparativeAmount?.toFixed(2)).toBe('300000.00');
      expect(report.beginningCash.comparativeAmount?.toFixed(2)).toBe('0.00');
      expect(report.endingCash.comparativeAmount?.toFixed(2)).toBe('300000.00');
    });
  });

  it('INV-18: states the basis of the books it was drawn from, and refuses to claim another', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const report = await reports.getCashFlowStatement(AUGUST);

      expect(report.header.statement).toBe('CASH_FLOW_STATEMENT');
      expect(report.header.basis).toBe('ACCRUAL');
      expect(report.header.periodStart).toEqual(AUGUST_START);

      await expect(reports.getCashFlowStatement({ ...AUGUST, basis: 'CASH' })).rejects.toThrow(
        /already money that actually moved/,
      );
    });
  });

  it('A6: every figure and every sentence arrives already formatted for the page', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const dto = toCashFlowStatementDto(await reports.getCashFlowStatement(AUGUST));

      // RS-11 — negatives in parentheses, decided server-side.
      expect(dto.direct.investing.total.display).toBe('(80000.00)');
      expect(dto.direct.investing.total.value).toBe('-80000.00');
      expect(dto.direct.operating.total.display).toBe('102000.00');
      expect(dto.notes.length).toBeGreaterThan(0);
      expect(dto.comparison.map((row) => row.activity)).toContain('TOTAL');
      expect(dto.presentationsAgree.verdict.length).toBeGreaterThan(0);
    });
  });
});
