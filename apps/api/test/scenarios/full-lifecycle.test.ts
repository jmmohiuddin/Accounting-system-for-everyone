import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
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
import { PrismaVendorCreditNoteUnitOfWork } from '../../src/repositories/vendor-credit-note-unit-of-work/vendor-credit-note-unit-of-work.js';
import { PrismaVendorRepository } from '../../src/repositories/vendor-repository/vendor.repository.js';
import { AccountResolverImpl } from '../../src/services/account-resolver/account-resolver.service.js';
import { BalanceEngineImpl } from '../../src/services/balance-engine/balance-engine.service.js';
import { ClientDueServiceImpl } from '../../src/services/client-due-service/client-due.service.js';
import { JournalPostingServiceImpl } from '../../src/services/journal-posting/journal-posting.service.js';
import { PrismaCashBasisRepository } from '../../src/services/report-service/basis/cash-basis-reader.js';
import { ReportServiceImpl } from '../../src/services/report-service/report.service.js';
import { activeTaxModule } from '../../src/services/tax-service/tax-service.js';
import { VendorDueServiceImpl } from '../../src/services/vendor-due-service/vendor-due.service.js';
import { runLedgerVerification } from '../../src/verification/ledger-verification.js';
import {
  createTestMoneyAccount,
  getFounderEquityAccounts,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import {
  createMonthlyPeriod,
  makeCloseService,
  recordingEvents,
} from '../services/close-service/close-fixture.js';
import { settleReviewSteps } from '../services/close-service/september-ledger.js';
import { txAsClient } from '../helpers/tx-as-client.js';
import { txRepositories } from '../helpers/tx-repositories.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * ═══════════════════════════════════════════════════════════════════════
 *  THE FULL-LIFECYCLE INTEGRATION PROOF
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every module in this system is tested in isolation. Until this file,
 * nothing exercised them TOGETHER against one ledger — and "every module
 * passes alone" and "the system is correct together" are different claims.
 * Only the second one matters to somebody trusting these books with real
 * money.
 *
 * One business, one month, driven through the REAL services: capital from
 * both founders, invoices raised through the tax module, one settled and
 * one left outstanding across the period boundary, a bill, a vendor credit
 * note, and a bill paid in cash. Then every report is asked about the same
 * ledger and required to agree.
 *
 * ── WHAT THIS DELIBERATELY DOES NOT COVER, AND WHY ────────────────────
 *
 * **Inventory and COGS are absent.** Not an oversight and not a scope cut
 * for convenience: as of this file there is NO code path that posts an
 * inventory purchase or consumes a cost layer into the ledger.
 * `services/inventory-service/` is `costing.ts` and `worksheet.ts` — both
 * pure functions — and the three inventory repositories plus
 * `inventory-unit-of-work` are consumed by nothing outside themselves. No
 * service, no route.
 *
 * Simulating the missing path here — planning a consumption with the pure
 * costing function and hand-posting the COGS entry — would have produced a
 * green assertion that proves the opposite of what it claims: that a
 * derivation THIS TEST performed agrees with itself. An integration proof
 * that fills in a module's missing half is not a proof of integration.
 * Reported instead.
 *
 * ── THE BOOKS ─────────────────────────────────────────────────────────
 *
 * SEPTEMBER 2026 — a monthly period nested inside the seeded statutory
 * year, so Trigger 10 governs a September posting by the September period
 * (shortest containing period wins).
 *
 *   09-01  Maruf capital in              Dr 1100 Bank 500,000  Cr 3100 500,000
 *   09-01  Mohiuddin capital in          Dr 1100 Bank 300,000  Cr 3200 300,000
 *   09-05  Invoice A, 200,000 + 5% VAT   Dr 1200 AR   210,000  Cr 4100 200,000
 *                                                              Cr 2300  10,000
 *   09-10  Bill 1, facilities, unpaid    Dr 6100       60,000  Cr 2100  60,000
 *   09-12  Vendor credit note on Bill 1  Dr 2100       10,000  Cr contra 10,000
 *   09-14  Bill 2, marketing             Dr 6300       20,000  Cr 2100  20,000
 *   09-15  Bill 2 paid in full           Dr 2100       20,000  Cr 1100  20,000
 *   09-20  Invoice A receipted in full   Dr 1100 Bank 210,000  Cr 1200 210,000
 *   09-25  Invoice B, 100,000 + 5% VAT   Dr 1200 AR   105,000  Cr 4100 100,000
 *          [LEFT OUTSTANDING]                                  Cr 2300   5,000
 *
 * Invoice B is unsettled ON PURPOSE. With every invoice receipted, the
 * accrual and cash bases agree trivially and the comparison between them
 * proves nothing — the divergence has to be there to be measured.
 *
 * The VAT rate is 5% (BR-15 / RV-08), and it is the TAX MODULE's answer,
 * not a constant this test wrote: `activeTaxModule().computeSalesTax` is
 * called for each invoice and its figure handed to the accounting core,
 * which is the FR-210 seam.
 *
 * ── THE HAND-COMPUTED ANSWERS ─────────────────────────────────────────
 *
 * CASH (one money location)
 *   +500,000 +300,000 −20,000 +210,000                    =   990,000
 *
 * INCOME STATEMENT, September, ACCRUAL
 *   Revenue        200,000 + 100,000                      =   300,000
 *   Facilities     60,000
 *   Marketing      20,000
 *   less contra-expense (the vendor credit note)          =   (10,000)
 *   Total cost                                            =    70,000
 *   NET INCOME                                            =   230,000
 *
 *   The credit note credits a CONTRA-EXPENSE account, never the original
 *   category (see `accrual-posting.ts`): "we were billed 60,000 and
 *   returned 10,000 of it" and "we were billed 50,000" are different
 *   histories. Net income is the same either way; the presentation is not.
 *
 * BALANCE SHEET at 30 September
 *   Bank                                                      990,000
 *   Accounts receivable  210,000 + 105,000 − 210,000            105,000
 *   TOTAL ASSETS                                            = 1,095,000
 *
 *   Accounts payable  60,000 − 10,000 + 20,000 − 20,000          50,000
 *   VAT payable       10,000 + 5,000                             15,000
 *   TOTAL LIABILITIES                                       =    65,000
 *
 *   Capital           500,000 + 300,000                         800,000
 *   Earnings not yet closed                                     230,000
 *   TOTAL EQUITY                                            = 1,030,000
 *
 *   65,000 + 1,030,000 = 1,095,000 = TOTAL ASSETS   ✓ INV-02
 *
 * CASH FLOW, September — both presentations, hand-computed separately
 *   DIRECT (cash-touching entries, non-cash legs)
 *     Operating   1200 AR receipted                          +210,000
 *                 2100 AP paid                                (20,000)
 *                                                            =+190,000
 *     Financing   3100 + 3200 capital                         +800,000
 *     NET CHANGE                                              = 990,000
 *
 *   INDIRECT (account movements; never opens a journal line)
 *     Net income                                              +230,000
 *     Working capital  AR up 105,000                          (105,000)
 *                      AP up 50,000                            +50,000
 *                      VAT payable up 15,000                   +15,000
 *     NET CASH FROM OPERATING                                 =+190,000
 *     Financing                                               +800,000
 *     NET CHANGE                                              = 990,000
 *
 *   The two agree at 190,000 operating and 990,000 net — TR-RPT-01 on real
 *   books rather than on a fixture.
 *
 * CASH BASIS vs ACCRUAL, September — the divergence, named
 *   Accrual net income                                         230,000
 *   Cash basis: revenue to the extent RECEIVED   200,000
 *               cost to the extent PAID          (20,000)
 *                                                            =  180,000
 *   DIFFERENCE                                              =   50,000
 *
 *   And it is exactly accountable: 100,000 of revenue invoiced and not
 *   received, less 50,000 of cost incurred and not paid (60,000 billed
 *   less the 10,000 credit note). 100,000 − 50,000 = 50,000.
 */

const SEPTEMBER_START = utc('2026-09-01');
const SEPTEMBER_END = utc('2026-09-30');
const AS_AT_MONTH_END = new Date('2026-09-30T23:59:59.999Z');

function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function money(value: Prisma.Decimal | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

/** Re-derived from journal_lines directly, never through a service — A4:
 * verification never trusts the production path to grade its own homework. */
async function accountMovement(
  tx: Prisma.TransactionClient,
  accountId: string,
): Promise<Prisma.Decimal> {
  const lines = await tx.journalLine.findMany({ where: { accountId } });
  return lines.reduce(
    (total, line) => total.plus(line.debit).minus(line.credit),
    new Prisma.Decimal(0),
  );
}

async function creditBalance(
  tx: Prisma.TransactionClient,
  accountId: string,
): Promise<Prisma.Decimal> {
  return (await accountMovement(tx, accountId)).negated();
}

// ── Wiring: the real services, all scoped to one test transaction ───────

function buildServices(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  const resolver = new AccountResolverImpl(accounts);
  const moneyAccounts = new PrismaMoneyAccountRepository(tx);
  const deals = new PrismaDealRepository(tx);
  const posting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));

  const clientDue = new ClientDueServiceImpl(
    new PrismaClientRepository(tx),
    new PrismaInvoiceRepository(tx),
    accounts,
    resolver,
    moneyAccounts,
    posting,
    new PrismaReceiptUnitOfWork(txAsClient(tx)),
    undefined,
    deals,
    new PrismaInvoiceUnitOfWork(txAsClient(tx)),
    new PrismaCreditNoteUnitOfWork(txAsClient(tx)),
  );

  const vendorDue = new VendorDueServiceImpl(
    new PrismaVendorRepository(tx),
    new PrismaBillRepository(tx),
    accounts,
    resolver,
    moneyAccounts,
    posting,
    new PrismaPaymentUnitOfWork(txAsClient(tx)),
    undefined,
    new PrismaBillUnitOfWork(txAsClient(tx)),
    new PrismaVendorCreditNoteUnitOfWork(txAsClient(tx)),
  );

  const repos = txRepositories(tx);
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
    { publish: () => {} },
    repos.journalLines,
    undefined,
    // Scoped to THIS transaction, and the omission is silent rather than
    // loud — `ReportServiceImpl`'s own constructor comment warns about it:
    // left to its default this reads the global client, so the cash column
    // would report on COMMITTED data while the accrual column reported on
    // the transaction's. The first draft of this test omitted it and got a
    // cash-basis net income of 0.00 with nothing raising an error.
    new PrismaCashBasisRepository(tx),
  );

  return { clientDue, vendorDue, reports, balances, deals, accounts, resolver, posting };
}

/**
 * Posts the September books through the real services and returns what a
 * later assertion needs to name.
 *
 * Capital is posted through the raw journal helpers rather than an Equity
 * Engine call, for the same reason `scenario-helpers.ts` does: there is no
 * founder-facing capital service, and the entry's shape (debit cash, credit
 * that founder's own capital account, `founderId` stamped on the equity
 * line) is what INV-09's owner-attribution check actually reads.
 */
async function buildSeptember(tx: Prisma.TransactionClient) {
  const { maruf, mohiuddin } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx, { name: 'Lifecycle Bank' });
  const services = buildServices(tx);
  const tax = activeTaxModule();

  const bankAccount = await getSeededAccount(tx, '1100');

  // ── Capital from BOTH founders ────────────────────────────────────
  // Both, not one: owner attribution is a real invariant, and a
  // single-owner ledger cannot exercise it — every equity line would
  // trivially belong to the only founder there is.
  for (const [founder, amount] of [
    [maruf, '500000'],
    [mohiuddin, '300000'],
  ] as const) {
    const { capital } = await getFounderEquityAccounts(tx, founder.id);
    const entry = await insertJournalEntry(tx, {
      entryType: 'CAPITAL_CONTRIBUTION',
      entryDate: utc('2026-09-01'),
      createdByFounderId: founder.id,
      reason: 'Founder capital contribution',
    });
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: bankAccount.id,
      debit: amount,
      moneyAccountId: bank.id,
    });
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: capital.id,
      credit: amount,
      founderId: founder.id,
    });
  }

  // ── A customer, a deal, and two invoices through the tax module ───
  const customer = await services.clientDue.createClient({ name: 'Rafiq Electronics' });
  const deal = await services.deals.create({
    id: generateId(),
    clientId: customer.id,
    title: 'Lifecycle Deal',
    totalValue: '300000.00',
    startDate: SEPTEMBER_START,
    createdByFounderId: maruf.id,
  });

  /** The FR-210 seam: the module computes, the core is told. */
  async function invoice(subtotal: string, issueDate: Date) {
    const computed = tax.computeSalesTax({
      taxableAmount: new Prisma.Decimal(subtotal),
      exempt: false,
      onDate: issueDate,
    });
    const { created } = await services.clientDue.createInvoice({
      clientId: customer.id,
      dealId: deal.id,
      revenueAccountCode: '4100',
      vatExempt: false,
      taxAmount: computed.amount.toFixed(2),
      issueDate,
      lines: [
        { description: 'Services rendered', amount: new Prisma.Decimal(subtotal).toFixed(2) },
      ],
      createdByFounderId: maruf.id,
    });
    return { invoice: created, tax: computed.amount };
  }

  const invoiceA = await invoice('200000', utc('2026-09-05'));
  const invoiceB = await invoice('100000', utc('2026-09-25'));

  // ── A supplier, two bills, a credit note and a payment ────────────
  const supplier = await services.vendorDue.createVendor({ name: 'Dhaka Facilities Ltd' });

  const bill1 = await services.vendorDue.createBill({
    vendorId: supplier.id,
    categoryAccountCode: '6100',
    billDate: utc('2026-09-10'),
    dueDate: utc('2026-10-10'),
    lines: [{ description: 'September facilities', amount: '60000.00' }],
    createdByFounderId: maruf.id,
  });

  await services.vendorDue.recordVendorCreditNote({
    billId: bill1.bill.id,
    amount: '10000.00',
    kind: 'PURCHASE_RETURN',
    reason: 'Returned equipment hired for a cancelled event',
    noteDate: utc('2026-09-12'),
    createdByFounderId: maruf.id,
  });

  const bill2 = await services.vendorDue.createBill({
    vendorId: supplier.id,
    categoryAccountCode: '6300',
    billDate: utc('2026-09-14'),
    dueDate: utc('2026-10-14'),
    lines: [{ description: 'September marketing', amount: '20000.00' }],
    createdByFounderId: maruf.id,
  });

  await services.vendorDue.recordPayment({
    billId: bill2.bill.id,
    amount: '20000.00',
    moneyAccountId: bank.id,
    paidDate: utc('2026-09-15'),
    createdByFounderId: maruf.id,
  });

  // ── Invoice A settled; Invoice B deliberately left outstanding ────
  await services.clientDue.recordReceipt({
    invoiceId: invoiceA.invoice.invoice.id,
    amount: money(new Prisma.Decimal('200000').plus(invoiceA.tax)),
    moneyAccountId: bank.id,
    receivedDate: utc('2026-09-20'),
    createdByFounderId: maruf.id,
  });

  return { ...services, maruf, mohiuddin, bank, customer, invoiceA, invoiceB, bill1, bill2 };
}

const SEPTEMBER_PERIOD = { startDate: SEPTEMBER_START, endDate: AS_AT_MONTH_END };

describe.runIf(dbAvailable)('Full lifecycle — one business, every module, one ledger', () => {
  it('the tax module decides the VAT, and the core posts what it was told (FR-210)', async () => {
    await withRollback(async (tx) => {
      const { invoiceA, invoiceB } = await buildSeptember(tx);

      // 5% of 200,000 and of 100,000 — the module's figures, hand-checked.
      expect(invoiceA.tax.toFixed(2)).toBe('10000.00');
      expect(invoiceB.tax.toFixed(2)).toBe('5000.00');

      const vatAccount = await getSeededAccount(tx, '2300');
      const lines = await tx.journalLine.findMany({ where: { accountId: vatAccount.id } });
      const owed = lines.reduce((sum, l) => sum + Number(l.credit) - Number(l.debit), 0);
      expect(owed).toBe(15000);
    });
  });

  it('all sixteen verification checks pass on the finished books', async () => {
    await withRollback(async (tx) => {
      await buildSeptember(tx);

      const report = await runLedgerVerification(tx);
      const failures = report.checks
        .filter((check) => check.status === 'FAIL')
        .map((check) => `${check.id}: ${check.message}`);

      expect(failures).toEqual([]);
      // The count is asserted too. A check that stopped being registered
      // would otherwise make this test PASS by running fewer of them.
      expect(report.checks.length).toBeGreaterThanOrEqual(16);
    });
  });

  it('the Balance Sheet balances, at the hand-computed figures', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildSeptember(tx);
      const sheet = await reports.getBalanceSheet({ asOf: AS_AT_MONTH_END });

      expect(money(sheet.totalAssets.amount)).toBe('1095000.00');
      expect(money(sheet.totalLiabilities.amount)).toBe('65000.00');
      expect(money(sheet.totalEquity.amount)).toBe('1030000.00');
      expect(sheet.equation.agrees).toBe(true);
      expect(money(sheet.equation.difference)).toBe('0.00');
    });
  });

  it('the Income Statement reports the hand-computed net income', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildSeptember(tx);
      const income = await reports.getIncomeStatement(SEPTEMBER_PERIOD);

      expect(money(income.revenue.total.amount)).toBe('300000.00');
      expect(money(income.netIncome.amount)).toBe('230000.00');
    });
  });

  it("INV-10's three legs agree: cash flow, Balance Sheet, and the money locations", async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildSeptember(tx);
      const [cashFlow, sheet] = await Promise.all([
        reports.getCashFlowStatement(SEPTEMBER_PERIOD),
        reports.getBalanceSheet({ asOf: AS_AT_MONTH_END }),
      ]);

      expect(money(cashFlow.endingCash.amount)).toBe('990000.00');
      // Leg 1 against leg 2.
      expect(money(cashFlow.endingCash.amount)).toBe(money(sheet.cashTieOut.left));
      // Leg 2 against leg 3, and leg 1 against leg 3.
      expect(sheet.cashTieOut.agrees).toBe(true);
      expect(cashFlow.endingCashTieOut.agrees).toBe(true);
      expect(cashFlow.movementTieOut.agrees).toBe(true);
    });
  });

  it('TR-RPT-01: direct and indirect cash flow agree, on real books', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildSeptember(tx);
      const cashFlow = await reports.getCashFlowStatement(SEPTEMBER_PERIOD);

      // Hand-computed, section by section, in this file's header.
      expect(money(cashFlow.direct.operating.total.amount)).toBe('190000.00');
      expect(money(cashFlow.direct.financing.total.amount)).toBe('800000.00');
      expect(money(cashFlow.indirect.operatingTotal.amount)).toBe('190000.00');
      expect(money(cashFlow.indirect.netIncome.amount)).toBe('230000.00');

      expect(money(cashFlow.direct.netChangeInCash.amount)).toBe('990000.00');
      expect(money(cashFlow.indirect.netChangeInCash.amount)).toBe('990000.00');
      expect(cashFlow.presentationsAgree.agrees).toBe(true);
    });
  });

  // ══════════════════════════════════════════════════════════════════
  //  The close, the lock, and what a sealed period refuses
  // ══════════════════════════════════════════════════════════════════

  /**
   * INV-09 across a real close, on books that were not built for it.
   *
   *   Net income for September                              230,000
   *   Distributions in September                                  0
   *   ΔRetained earnings across the close = 230,000 − 0  =  230,000
   *
   * The four closing steps sweep every temporary account into Income
   * Summary and Income Summary into Retained Earnings, so the movement in
   * retained earnings across the close must equal the net income the
   * Income Statement reported for the same period, to the paisa.
   */
  it('the close moves exactly the net income the Income Statement reported (INV-09)', async () => {
    await withRollback(async (tx) => {
      const { reports, maruf } = await buildSeptember(tx);
      const period = await createMonthlyPeriod(tx, SEPTEMBER_START, SEPTEMBER_END);
      const close = makeCloseService(tx, recordingEvents());

      const retained = await getSeededAccount(tx, '3300');
      const before = await creditBalance(tx, retained.id);
      const income = await reports.getIncomeStatement(SEPTEMBER_PERIOD);

      await close.startClose(period.id, maruf.id);
      await settleReviewSteps(close, period.id, maruf.id);
      const closed = await close.postClosingEntries(period.id, maruf.id);

      expect(closed.verification.passed).toBe(true);
      expect(closed.fiscalPeriod.status).toBe('CLOSED');

      const after = await creditBalance(tx, retained.id);
      // Derived straight from journal_lines, never read back from the close
      // service — A4: verification never trusts the production path to grade
      // its own homework.
      expect(money(after.minus(before))).toBe('230000.00');
      expect(money(after.minus(before))).toBe(money(income.netIncome.amount));
    });
  });

  it('every temporary account is zero once the period is closed (INV-15)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await buildSeptember(tx);
      const period = await createMonthlyPeriod(tx, SEPTEMBER_START, SEPTEMBER_END);
      const close = makeCloseService(tx, recordingEvents());

      await close.startClose(period.id, maruf.id);
      await settleReviewSteps(close, period.id, maruf.id);
      await close.postClosingEntries(period.id, maruf.id);

      const temporary = await tx.account.findMany({
        where: { type: { in: ['REVENUE', 'EXPENSE'] } },
      });
      for (const account of temporary) {
        const balance = await accountMovement(tx, account.id);
        expect(`${account.code}: ${money(balance)}`).toBe(`${account.code}: 0.00`);
      }
    });
  });

  it('the books still verify, and still balance, after the close', async () => {
    await withRollback(async (tx) => {
      const { reports, maruf } = await buildSeptember(tx);
      const period = await createMonthlyPeriod(tx, SEPTEMBER_START, SEPTEMBER_END);
      const close = makeCloseService(tx, recordingEvents());

      await close.startClose(period.id, maruf.id);
      await settleReviewSteps(close, period.id, maruf.id);
      await close.postClosingEntries(period.id, maruf.id);

      const verification = await runLedgerVerification(tx);
      expect(
        verification.checks.filter((c) => c.status === 'FAIL').map((c) => `${c.id}: ${c.message}`),
      ).toEqual([]);

      // The equation still holds, and the totals are unchanged: a close
      // moves earnings WITHIN equity, so it must not alter what the business
      // owns or owes by a paisa.
      const sheet = await reports.getBalanceSheet({ asOf: AS_AT_MONTH_END });
      expect(money(sheet.totalAssets.amount)).toBe('1095000.00');
      expect(money(sheet.totalEquity.amount)).toBe('1030000.00');
      expect(sheet.equation.agrees).toBe(true);

      // And cash is untouched by a close — INV-10's three legs still agree.
      const cashFlow = await reports.getCashFlowStatement(SEPTEMBER_PERIOD);
      expect(money(cashFlow.endingCash.amount)).toBe('990000.00');
      expect(cashFlow.endingCashTieOut.agrees).toBe(true);
    });
  });

  it('a LOCKED period refuses a backdated posting, and names the period (Trigger 10)', async () => {
    await withRollback(async (tx) => {
      const { maruf, bank } = await buildSeptember(tx);
      const period = await createMonthlyPeriod(tx, SEPTEMBER_START, SEPTEMBER_END);
      const close = makeCloseService(tx, recordingEvents());

      await close.startClose(period.id, maruf.id);
      await settleReviewSteps(close, period.id, maruf.id);
      await close.postClosingEntries(period.id, maruf.id);
      const locked = await close.lockPeriod(period.id, maruf.id);
      expect(locked.status).toBe('LOCKED');

      // A perfectly ordinary, perfectly balanced entry — dated inside a
      // period that has been sealed. Nothing about the entry is wrong; the
      // date is.
      const bankAccount = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const attempt = async () => {
        const entry = await insertJournalEntry(tx, {
          entryType: 'REVENUE',
          entryDate: utc('2026-09-18'),
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bankAccount.id,
          debit: '1000',
          moneyAccountId: bank.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: revenue.id,
          credit: '1000',
        });
      };

      // Trigger 10 fires BEFORE INSERT on the entry, so the refusal arrives
      // on the first statement rather than at commit.
      await expect(attempt()).rejects.toThrow(/PL-01|closed or locked/i);
    });
  });

  it('cash basis and accrual basis diverge by an amount that can be named', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildSeptember(tx);
      const comparison = await reports.getBasisComparison(SEPTEMBER_PERIOD);

      expect(money(comparison.accrualStatement.netIncome.amount)).toBe('230000.00');
      expect(money(comparison.cashStatement.netIncome.amount)).toBe('180000.00');
      expect(money(comparison.netIncomeDifference)).toBe('50000.00');

      // 100,000 invoiced and not received, less 50,000 incurred and not
      // paid. The reconciliation's own parts must sum to the difference —
      // a comparison whose parts do not add to its whole teaches the wrong
      // thing, which is the one job FR-156 gives this screen.
      const summed = comparison.reconciliation.reduce(
        (total, line) => total.plus(line.difference),
        new Prisma.Decimal(0),
      );
      expect(money(summed)).toBe(money(comparison.netIncomeDifference));
    });
  });
});
