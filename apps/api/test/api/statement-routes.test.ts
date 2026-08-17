import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { getSeededFounders, isLiveDatabaseAvailable } from '../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Route-level cover for the four statement endpoints (M16, FR-150…FR-158).
 *
 * The scenario suite proves the FIGURES are right
 * (report-service/financial-statements.test.ts, with hand-computed
 * expectations). This suite proves the WIRE FORMAT is right, which no
 * service-level test can: every response goes through a Zod schema that
 * STRIPS any field the schema does not declare, so a mapper that produces
 * a field the schema forgot loses it silently and only an HTTP-level
 * assertion catches it.
 *
 * Read-only throughout — it posts nothing, so it is safe against the
 * shared database under the same write-safety policy api-integration.test.ts
 * documents.
 */
describe.skipIf(!dbAvailable)('Financial statement routes (live database)', () => {
  let app: FastifyInstance;
  let token: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });
  const MONEY = /^-?\d+\.\d{2}$/;

  it('GET /reports/trial-balance carries its verdict, its scope and the FR-63 limitations', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/trial-balance?asOf=2026-08-15&scope=UNADJUSTED',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.scope).toBe('UNADJUSTED');
    expect(body.header.basis).toBe('ACCRUAL');
    expect(typeof body.verdict).toBe('string');
    expect(body.limitations.cannotCatch).toHaveLength(3);
    expect(body.totalDebit).toMatch(MONEY);
  });

  it('GET /reports/balance-sheet asserts the equation and the cash tie-out in the response', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/balance-sheet?asOf=2026-08-15&comparativeAsOf=2026-07-31',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.header.statement).toBe('BALANCE_SHEET');
    expect(body.totalAssets.value).toMatch(MONEY);
    // RS-11 travels as its own field, computed by the backend.
    expect(typeof body.totalAssets.display).toBe('string');
    expect(body.totalAssets.comparativeValue).toMatch(MONEY);
    // INV-02 and INV-10, asserted rather than implied.
    expect(body.equation.agrees).toBe(true);
    expect(body.equation.verdict).toContain('accounting equation');
    expect(body.cashTieOut.agrees).toBe(true);
    // FR-151. The register is not wired in, so a non-zero loan balance is
    // reported as unsplit-and-said-so; a zero balance has nothing to split.
    // Either way the note explains which, and the split can never invent or
    // lose a taka: the two portions always add back to the ledger balance.
    expect(typeof body.loans.note).toBe('string');
    expect(body.loans.note.length).toBeGreaterThan(0);
    const portions =
      Number(body.loans.currentPortion.value) + Number(body.loans.longTermPortion.value);
    expect(portions.toFixed(2)).toBe(Number(body.loans.total.value).toFixed(2));
    if (Number(body.loans.total.value) !== 0) {
      expect(body.loans.available).toBe(false);
      expect(body.loans.note).toContain('Treat the split as unknown rather than as zero');
    }
  });

  it('GET /reports/income-statement returns every AC-158 subtotal plus the two structural notes', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/income-statement?startDate=2026-08-01&endDate=2026-08-15',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    for (const field of [
      'netSales',
      'grossProfit',
      'operatingIncome',
      'incomeBeforeTax',
      'incomeTaxExpense',
      'netIncome',
    ]) {
      expect(body[field].value).toMatch(MONEY);
    }
    expect(body.cogsNote).toContain('gross profit equals net sales');
    expect(body.incomeTaxNote).toContain('whether or not a tax module is enabled');
  });

  it('GET /reports/retained-earnings presents itself as the bridge (AC-165)', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/retained-earnings?startDate=2026-08-01&endDate=2026-08-15',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.bridge.fromStatement).toBe('INCOME_STATEMENT');
    expect(body.bridge.toStatement).toBe('BALANCE_SHEET');
    expect(body.bridge.netIncomeConsumed.value).toMatch(MONEY);
    expect(body.notes).toHaveLength(2);
    expect(body.formula).toContain('Beginning retained earnings');
    expect(Array.isArray(body.owners)).toBe(true);
  });

  it('GET /reports/financial-statements returns all three with their tie-outs (FR-158)', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/financial-statements?startDate=2026-08-01&endDate=2026-08-15',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.incomeStatement.header.statement).toBe('INCOME_STATEMENT');
    expect(body.statementOfRetainedEarnings.header.statement).toBe(
      'STATEMENT_OF_RETAINED_EARNINGS',
    );
    expect(body.balanceSheet.header.statement).toBe('BALANCE_SHEET');
    expect(body.tieOuts.allAgree).toBe(true);
    expect(body.tieOuts.netIncome.agrees).toBe(true);
    expect(body.tieOuts.equityMovement.agrees).toBe(true);
    expect(body.tieOuts.cash.agrees).toBe(true);
    expect(body.tieOuts.balanceSheet.agrees).toBe(true);
  });

  it('rejects a comparative period with only one end supplied — half a period is not a period', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/income-statement?startDate=2026-08-01&endDate=2026-08-15&comparativeStartDate=2026-07-01',
      headers: auth(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  // ── FR-155 / FR-156: the basis on the wire ────────────────────────────

  it('GET /reports/income-statement?basis=CASH stamps the basis it ACTUALLY applied', async () => {
    // The header used to carry a hardcoded constant, so it said ACCRUAL
    // whatever happened. This is the assertion that the stamp now follows
    // the work (INV-18's disclosure half, TR-RPT-03).
    const res = await app.inject({
      url: '/api/v1/reports/income-statement?startDate=2026-08-01&endDate=2026-08-31&basis=CASH',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.header.basis).toBe('CASH');
    expect(body.header.basisNote).toContain('only to the extent it was actually received');
    // TR-RPT-03: no gross profit line on a cash basis, and the report says so.
    expect(body.grossProfitMarginPercent).toBeNull();
    expect(body.cogsNote).toContain('no gross profit line on a cash basis');
  });

  it('GET /reports/income-statement defaults to ACCRUAL and carries no cash-basis block', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/income-statement?startDate=2026-08-01&endDate=2026-08-31',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.header.basis).toBe('ACCRUAL');
    // NULL, not a zeroed summary — no filter was applied, which is a
    // different fact from a filter that changed nothing. The response schema
    // has to permit null or it would strip the distinction on the way out.
    expect(body.cashBasis).toBeNull();
  });

  it('serialises the cash-basis explanation block in full', async () => {
    // A Fastify response schema SERIALISES through itself, so a field the
    // schema forgot is deleted from every client rather than merely
    // unvalidated. Asserting the COMPLETE key set, not just the ones added
    // last, is what stops the next field being dropped silently.
    const res = await app.inject({
      url: '/api/v1/reports/income-statement?startDate=2026-08-01&endDate=2026-08-31&basis=CASH',
      headers: auth(),
    });
    const body = res.json();
    expect(Object.keys(body.cashBasis).sort()).toEqual(['adjustments', 'notes']);
    expect(Object.keys(body.cashBasis.adjustments).sort()).toEqual([
      'expenseAddedBack',
      'expenseRemoved',
      'nonCashExpenseExcluded',
      'notYetReTimed',
      'revenueAddedBack',
      'revenueRemoved',
      'unattributed',
    ]);
    for (const value of Object.values(body.cashBasis.adjustments)) {
      expect(value).toMatch(MONEY);
    }
  });

  it('refuses basis=CASH on the statements that have no cash-basis form', async () => {
    // Accepted as a parameter and refused as a VALUE, with the reason —
    // never silently producing accrual figures under a CASH heading, and
    // never a schema-level "unknown parameter" 400 that reads as a bug.
    for (const url of [
      '/api/v1/reports/balance-sheet?asOf=2026-08-31&basis=CASH',
      '/api/v1/reports/trial-balance?basis=CASH',
      '/api/v1/reports/retained-earnings?startDate=2026-08-01&endDate=2026-08-31&basis=CASH',
      '/api/v1/reports/financial-statements?startDate=2026-08-01&endDate=2026-08-31&basis=CASH',
      // FR-154. Every figure on a Cash Flow Statement is already money that
      // moved, so there is nothing for the basis filter to re-time.
      '/api/v1/reports/cash-flow?startDate=2026-08-01&endDate=2026-08-31&basis=CASH',
    ]) {
      const res = await app.inject({ url, headers: auth() });
      expect(res.statusCode, url).toBe(400);
      expect(res.json().error.message, url).toContain('will not pretend to');
    }
  });

  it('GET /reports/cash-flow returns BOTH presentations and asserts they agree', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/cash-flow?startDate=2026-08-01&endDate=2026-08-31',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    // FR-154's two presentations, on one response. Which one a reader sees
    // is the client's choice; both are always computed here (A6).
    expect(body.header.statement).toBe('CASH_FLOW_STATEMENT');
    expect(body.header.basis).toBe('ACCRUAL');
    for (const section of [
      body.direct.operating,
      body.direct.investing,
      body.direct.financing,
      body.direct.unclassified,
      body.indirect.investing,
      body.indirect.financing,
      body.indirect.unclassified,
      body.indirect.nonCashAdjustments,
      body.indirect.reclassifiedItems,
      body.indirect.workingCapitalChanges,
    ]) {
      expect(section.total.value).toMatch(MONEY);
      // RS-11 survives the wire: the parenthesised form is a separate field
      // and is never a MoneyString.
      expect(typeof section.total.display).toBe('string');
      expect(Array.isArray(section.lines)).toBe(true);
    }

    // TR-RPT-01 and TR-RPT-02, asserted by the server and carried as
    // verdicts. These must hold on any real ledger, whatever is in it.
    expect(body.presentationsAgree.agrees).toBe(true);
    expect(body.movementTieOut.agrees).toBe(true);
    expect(body.endingCashTieOut.agrees).toBe(true);
    expect(body.presentationsAgree.difference.value).toBe('0.00');
    for (const tie of [body.presentationsAgree, body.movementTieOut, body.endingCashTieOut]) {
      expect(tie.verdict.length).toBeGreaterThan(40);
    }

    // The per-section comparison, with the TOTAL row TR-RPT-01 is about.
    expect(body.comparison.map((row: { activity: string }) => row.activity)).toContain('TOTAL');
    for (const row of body.comparison) {
      expect(row.explanation.length).toBeGreaterThan(40);
    }
    expect(body.notes.length).toBeGreaterThan(0);
  });

  it('GET /reports/cash-flow agrees with the Balance Sheet about cash at the same date', async () => {
    // INV-10's three legs, seen through the wire: the Cash Flow Statement's
    // ending cash, the Balance Sheet's cash line, and the money-location
    // total both of them are asserted against.
    const [cashFlow, balanceSheet] = await Promise.all([
      app.inject({
        url: '/api/v1/reports/cash-flow?startDate=2026-08-01&endDate=2026-08-31',
        headers: auth(),
      }),
      app.inject({ url: '/api/v1/reports/balance-sheet?asOf=2026-08-31', headers: auth() }),
    ]);
    expect(cashFlow.statusCode).toBe(200);
    expect(balanceSheet.statusCode).toBe(200);

    expect(cashFlow.json().endingCash.value).toBe(balanceSheet.json().cashTieOut.left.value);
    expect(cashFlow.json().endingCashTieOut.right.value).toBe(
      balanceSheet.json().cashTieOut.right.value,
    );
  });

  it('rejects a basis nobody has defined, before reaching the service', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/income-statement?startDate=2026-08-01&endDate=2026-08-31&basis=TAX',
      headers: auth(),
    });
    expect(res.statusCode).toBe(400);
  });

  it('GET /reports/basis-comparison returns both columns and a reconciliation that adds up', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/basis-comparison?startDate=2026-08-01&endDate=2026-08-31',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.accrualStatement.header.basis).toBe('ACCRUAL');
    expect(body.cashStatement.header.basis).toBe('CASH');
    expect(body.lines.map((line: { label: string }) => line.label)).toEqual([
      'Income',
      'Costs',
      'Depreciation',
      'Profit',
    ]);
    expect(body.netIncomeDifference).toMatch(MONEY);

    // The identity the screen rests on, asserted on the WIRE — after the
    // Decimals have become strings, which is where a rounding difference
    // would first become visible to a user.
    const summed = body.reconciliation.reduce(
      (total: number, line: { difference: string }) => total + Number(line.difference),
      0,
    );
    expect(summed.toFixed(2)).toBe(Number(body.netIncomeDifference).toFixed(2));

    // FR-156's actual requirement: every row says what its gap IS.
    for (const line of [...body.lines, ...body.reconciliation]) {
      expect(line.explanation.length).toBeGreaterThan(40);
    }
  });

  it('refuses to let the comparison be asked for on one basis', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/basis-comparison?startDate=2026-08-01&endDate=2026-08-31&basis=CASH',
      headers: auth(),
    });
    expect(res.statusCode).toBe(400);
  });
});
