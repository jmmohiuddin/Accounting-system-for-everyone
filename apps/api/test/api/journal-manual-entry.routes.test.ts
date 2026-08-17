import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { getSeededFounders, isLiveDatabaseAvailable } from '../helpers/db-test.js';

/**
 * `POST /api/v1/journal/manual-entry` (FR-40) over real HTTP dispatch.
 *
 * WRITE-SAFETY, same rule as `close.routes.test.ts`: this suite runs
 * against the live database and the journal is immutable (Trigger 5), so it
 * exercises only paths that COMMIT NOTHING — the auth gate, the request
 * schema, and rejections that happen before any row is written. Every rule
 * that requires an actual posting is covered against a rolled-back
 * transaction in test/services/journal-posting/manual-entry.service.test.ts.
 *
 * What this file is for that the service suite cannot cover: the route
 * schema is the layer that decides what shapes are even worth sending on,
 * and the acting founder being taken from the token rather than the body
 * (BR-03) is a property of the route, not of the service.
 */

const dbAvailable = await isLiveDatabaseAvailable();
const UNKNOWN_ID = '00000000-0000-0000-0000-000000000000';

describe.skipIf(!dbAvailable)('POST /journal/manual-entry (live database)', () => {
  let app: FastifyInstance;
  let token: string;
  let expenseAccountId: string;
  let payableAccountId: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
    expenseAccountId = (await prisma.account.findUniqueOrThrow({ where: { code: '6100' } })).id;
    payableAccountId = (await prisma.account.findUniqueOrThrow({ where: { code: '2100' } })).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });

  function post(payload: unknown, headers: Record<string, string> = auth()) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/journal/manual-entry',
      headers,
      payload: payload as Record<string, unknown>,
    });
  }

  /** A well-formed body, so each test below changes exactly one thing. */
  function validBody() {
    return {
      reason: 'A cost incurred but not yet billed',
      lines: [
        { accountId: expenseAccountId, debit: '100.00' },
        { accountId: payableAccountId, credit: '100.00' },
      ],
    };
  }

  it('is mounted under /api/v1', () => {
    expect(app.hasRoute({ method: 'POST', url: '/api/v1/journal/manual-entry' })).toBe(true);
  });

  it('is behind the authentication gate', async () => {
    const res = await post(validBody(), {});
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTHENTICATION_ERROR');
  });

  /**
   * Each rejection below is asserted on the SENTENCE, not merely on the
   * 400. The web form renders `error.message` verbatim, so a rule that
   * refuses with the platform's generic `"Request validation failed"` is a
   * rule the user cannot act on — which is exactly why these live in the
   * service rather than in the route schema (see routes/journal.ts).
   */
  it('rejects a one-line entry, saying why (V-01)', async () => {
    const res = await post({
      ...validBody(),
      lines: [{ accountId: expenseAccountId, debit: '100.00' }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/only one line/);
    expect(res.json().error.message).toMatch(/at least two/);
  });

  it('rejects a line carrying an amount on both sides, naming the line', async () => {
    const res = await post({
      ...validBody(),
      lines: [
        { accountId: expenseAccountId, debit: '100.00', credit: '100.00' },
        { accountId: payableAccountId, credit: '100.00' },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/^Line 1: /);
    expect(res.json().error.message).toMatch(/one side only/);
  });

  it('rejects a line carrying an amount on neither side, naming the line', async () => {
    const res = await post({
      ...validBody(),
      lines: [{ accountId: expenseAccountId }, { accountId: payableAccountId, credit: '100.00' }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/^Line 1: /);
    expect(res.json().error.message).toMatch(/records nothing/);
  });

  it('rejects a negative amount, naming the line', async () => {
    const res = await post({
      ...validBody(),
      lines: [
        { accountId: expenseAccountId, debit: '-100.00' },
        { accountId: payableAccountId, credit: '100.00' },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/^Line 1: /);
    expect(res.json().error.message).toMatch(/cannot be negative/);
  });

  it('rejects an unbalanced entry with both totals and the gap (BR-01)', async () => {
    const res = await post({
      ...validBody(),
      lines: [
        { accountId: expenseAccountId, debit: '100.00' },
        { accountId: payableAccountId, credit: '90.00' },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain('৳ 100');
    expect(res.json().error.message).toContain('৳ 90');
    expect(res.json().error.message).toContain('৳ 10 apart');
    expect(res.json().error.details).toMatchObject({ rule: 'BR-01' });
  });

  it('rejects an amount finer than a paisa', async () => {
    // Sub-paisa input is what makes the service check and the database
    // disagree about whether an entry balances (see the service suite).
    // The route refuses it outright rather than passing it on.
    const res = await post({
      ...validBody(),
      lines: [
        { accountId: expenseAccountId, debit: '0.005' },
        { accountId: payableAccountId, credit: '0.005' },
      ],
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a zero amount, naming the line', async () => {
    const res = await post({
      ...validBody(),
      lines: [
        { accountId: expenseAccountId, debit: '0.00' },
        { accountId: payableAccountId, credit: '0.00' },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/^Line 1: /);
  });

  it('requires a reason', async () => {
    // The entry posts as a formal adjustment (Architecture EQ-01) and has no
    // other field that records what it was for.
    const withoutReason: Record<string, unknown> = validBody();
    delete withoutReason.reason;
    expect((await post(withoutReason)).statusCode).toBe(400);
    expect((await post({ ...validBody(), reason: '   ' })).statusCode).toBe(400);
  });

  it('rejects an unknown account with a 400, not a database failure', async () => {
    const res = await post({
      ...validBody(),
      lines: [
        { accountId: UNKNOWN_ID, debit: '100.00' },
        { accountId: payableAccountId, credit: '100.00' },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
    expect(res.json().error.message).toMatch(/Line 1/);
  });

  it('ignores a createdByFounderId in the body — the actor comes from the token (BR-03)', async () => {
    // A founder must not be able to post as the other founder by editing a
    // request body. The field is not in the schema, so it is stripped
    // rather than honoured; the request is otherwise rejected here on its
    // single line, which keeps this test from writing anything.
    const res = await post({
      ...validBody(),
      createdByFounderId: UNKNOWN_ID,
      lines: [{ accountId: expenseAccountId, debit: '100.00' }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/only one line/);
  });
});
