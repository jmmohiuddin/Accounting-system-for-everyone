import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';

/**
 * SUCCESS-path ledger writes through the real HTTP API. Every entry
 * posted here is PERMANENT (immutable journal, Trigger 5) — that is the
 * point: this proves the full stack commits correctly, end to end.
 *
 * Opt-in via RUN_API_LEDGER_TESTS=1 and meant for a DISPOSABLE database
 * (`prisma migrate reset` afterwards), exactly like the stress suite's
 * RUN_STRESS_TESTS gate. Never run it against a ledger you care about.
 */

const dbAvailable = await isLiveDatabaseAvailable();
const optedIn = process.env.RUN_API_LEDGER_TESTS === '1';

describe.skipIf(!dbAvailable || !optedIn)('API ledger writes (PERMANENT, opt-in)', () => {
  let app: FastifyInstance;
  let token: string;
  let bankId: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: false });
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });

  it('capital investment -> expense -> reversal, all through HTTP, all consistent', async () => {
    const bank = await app.inject({
      method: 'POST',
      url: '/api/v1/money-accounts',
      headers: auth(),
      payload: { type: 'BANK', name: `Ledger Write Test ${Date.now()}` },
    });
    bankId = bank.json().id;

    // 1. Invest capital (funds the bank).
    const invest = await app.inject({
      method: 'POST',
      url: '/api/v1/journal/capital-investment',
      headers: auth(),
      payload: {
        founderId: (await getSeededFounders(prisma)).maruf.id,
        amount: '1000.00',
        moneyAccountId: bankId,
      },
    });
    expect(invest.statusCode).toBe(201);
    expect(invest.json().referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);

    // 2. Record an expense against it.
    const expense = await app.inject({
      method: 'POST',
      url: '/api/v1/journal/expense',
      headers: auth(),
      payload: {
        categoryAccountCode: '6200',
        amount: '250.00',
        moneyAccountId: bankId,
        description: 'API ledger-write test expense',
      },
    });
    expect(expense.statusCode).toBe(201);

    const afterExpense = await app.inject({
      url: `/api/v1/money-accounts/${bankId}`,
      headers: auth(),
    });
    expect(afterExpense.json().balance).toBe('750.00');

    // 3. Reverse the expense; balance restores.
    const reverse = await app.inject({
      method: 'POST',
      url: `/api/v1/journal/${expense.json().id}/reverse`,
      headers: auth(),
      payload: { reason: 'API ledger-write test reversal' },
    });
    expect(reverse.statusCode).toBe(201);
    expect(reverse.json().reversalOfOriginal.reversalOfEntryId).toBe(expense.json().id);

    const afterReverse = await app.inject({
      url: `/api/v1/money-accounts/${bankId}`,
      headers: auth(),
    });
    expect(afterReverse.json().balance).toBe('1000.00');

    // 4. The ledger stays provably clean after all of it.
    const trial = await app.inject({ url: '/api/v1/reports/trial-balance', headers: auth() });
    expect(trial.json().balanced).toBe(true);
  });
});
