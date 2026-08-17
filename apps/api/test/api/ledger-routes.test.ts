import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { getSeededFounders, isLiveDatabaseAvailable } from '../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Route-level cover for the ledger endpoints (FR-50…FR-53).
 *
 * The service suite proves the FIGURES are right, against hand-computed
 * expectations (services/report-service/ledger.test.ts). This suite proves
 * the WIRE FORMAT is right, which no service test can: every response
 * passes through a Zod schema that STRIPS any field the schema does not
 * declare, so a mapper producing a field the schema forgot loses it
 * silently — the running balance and the counter-account list are exactly
 * the fields a ledger is worthless without, and exactly the ones that would
 * vanish without a sound.
 *
 * Read-only throughout: it posts nothing, so it is safe against a shared
 * database under the same write-safety policy api-integration.test.ts
 * documents.
 */
describe.skipIf(!dbAvailable)('Ledger routes (live database)', () => {
  let app: FastifyInstance;
  let token: string;
  let accountId: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
    // Whatever the chart's first account happens to be. Deliberately not a
    // code literal (R-11): this suite is about the wire format, and it must
    // not pin itself to one company's chart to get it.
    const account = await prisma.account.findFirstOrThrow({ orderBy: { code: 'asc' } });
    accountId = account.id;
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });
  const MONEY = /^-?\d+\.\d{2}$/;
  const PERIOD = 'startDate=2026-07-01&endDate=2026-08-15';

  it('GET /reports/ledger/:accountId carries the opening balance, the running balance and the reconciliation', async () => {
    const res = await app.inject({
      url: `/api/v1/reports/ledger/${accountId}?${PERIOD}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.header.statement).toBe('ACCOUNT_LEDGER');
    expect(body.header.basis).toBe('ACCRUAL');
    expect(body.accountId).toBe(accountId);
    expect(['DEBIT', 'CREDIT']).toContain(body.normalBalance);
    expect(body.openingBalance).toMatch(MONEY);
    expect(body.closingBalance).toMatch(MONEY);

    // R-06 travels in the response, not only in a test.
    expect(body.reconciliation.reconciles).toBe(true);
    expect(body.reconciliation.difference).toBe('0.00');
    expect(typeof body.reconciliation.verdict).toBe('string');

    for (const line of body.lines) {
      expect(line.debit).toMatch(MONEY);
      expect(line.credit).toMatch(MONEY);
      // A6: the two fields the client must never derive for itself.
      expect(line.runningBalance).toMatch(MONEY);
      expect(line.movement).toMatch(MONEY);
      expect(Array.isArray(line.counterAccounts)).toBe(true);
      expect(typeof line.counterAccountSummary).toBe('string');
      expect(typeof line.isSplit).toBe('boolean');
      // FR-46 — an entry states its origin, so the drill path can continue
      // past the entry to the action that produced it.
      expect(line).toHaveProperty('sourceType');
      expect(line).toHaveProperty('sourceId');
    }
  });

  it('GET /reports/ledger/:accountId carries the T-account, ruled off equal on both sides (FR-51)', async () => {
    const res = await app.inject({
      url: `/api/v1/reports/ledger/${accountId}?${PERIOD}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const { tAccount } = res.json();

    expect(tAccount.debitTotal).toMatch(MONEY);
    expect(tAccount.debitTotal).toBe(tAccount.creditTotal);
    expect([null, 'DEBIT', 'CREDIT']).toContain(tAccount.balancingSide);
    expect([null, 'DEBIT', 'CREDIT']).toContain(tAccount.closingSide);
    expect(typeof tAccount.verdict).toBe('string');
  });

  it('GET /reports/ledger/:accountId is 404 for an account that does not exist', async () => {
    const res = await app.inject({
      url: `/api/v1/reports/ledger/018f4d3a-0000-7000-8000-000000000000?${PERIOD}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(404);
  });

  it('GET /reports/ledger/:accountId requires a period — a ledger with no start has no opening balance', async () => {
    const res = await app.inject({
      url: `/api/v1/reports/ledger/${accountId}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /reports/general-ledger cross-foots over the whole chart (FR-52)', async () => {
    const res = await app.inject({
      url: `/api/v1/reports/general-ledger?${PERIOD}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.header.statement).toBe('GENERAL_LEDGER');
    expect(body.totalDebits).toMatch(MONEY);
    expect(body.totalDebits).toBe(body.totalCredits);
    expect(body.crossFootAgrees).toBe(true);
    expect(body.crossFootVerdict).toContain('Cross-foots');
    expect(body.allAccountsReconcile).toBe(true);
    expect(typeof body.accountsWithActivity).toBe('number');

    for (const account of body.accounts) {
      expect(account.openingBalance).toMatch(MONEY);
      expect(account.closingBalance).toMatch(MONEY);
      expect(account.reconciles).toBe(true);
      expect(Array.isArray(account.lines)).toBe(true);
    }
  });

  it('GET /reports/general-ledger narrows to one account, and says its totals are not expected to agree', async () => {
    const res = await app.inject({
      url: `/api/v1/reports/general-ledger?${PERIOD}&accountId=${accountId}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(
      body.accounts.every((account: { accountId: string }) => account.accountId === accountId),
    ).toBe(true);
    expect(body.crossFootVerdict).toContain('Filtered');
  });

  it('both ledger endpoints require authentication', async () => {
    const ledger = await app.inject({ url: `/api/v1/reports/ledger/${accountId}?${PERIOD}` });
    const general = await app.inject({ url: `/api/v1/reports/general-ledger?${PERIOD}` });
    expect(ledger.statusCode).toBe(401);
    expect(general.statusCode).toBe(401);
  });
});
