import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';
import { seededAccountCodes } from '../../prisma/chart-of-accounts.js';

/**
 * End-to-end API integration over the live database — real HTTP dispatch
 * (inject), real services, real repositories, real Postgres triggers.
 *
 * Write-safety policy: the immutable journal (Trigger 5) makes committed
 * entries PERMANENT, so this suite only exercises ledger writes that are
 * guaranteed to abort (trigger-rejected postings roll back completely and
 * leave no rows). Successful posting flows live in
 * api-ledger-write.test.ts behind RUN_API_LEDGER_TESTS=1, meant for a
 * disposable database. Money-account rows created here carry no journal
 * history, so they can be (and are) hard-deleted in cleanup.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('API integration (live database)', () => {
  let app: FastifyInstance;
  let token: string;
  const createdMoneyAccountIds: string[] = [];
  const createdTagIds: string[] = [];
  const createdSubscriptionIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
  });

  afterAll(async () => {
    if (createdSubscriptionIds.length > 0) {
      // Never renewed in this suite (the immutable-journal write-safety
      // policy above), so no journal_entry/recurring_item_renewal row
      // exists to worry about -- safe to hard-delete, same reasoning as
      // Money Accounts.
      await prisma.recurringItem.deleteMany({ where: { id: { in: createdSubscriptionIds } } });
    }
    if (createdMoneyAccountIds.length > 0) {
      await prisma.moneyAccount.deleteMany({ where: { id: { in: createdMoneyAccountIds } } });
    }
    if (createdTagIds.length > 0) {
      // entity_tags rows are removed by the ON DELETE behavior of neither
      // side (no cascade -- polymorphic, no FK at all, see schema.prisma) --
      // deleted explicitly first so a leftover attachment never survives a
      // tag's own deletion.
      await prisma.entityTag.deleteMany({ where: { tagId: { in: createdTagIds } } });
      await prisma.tag.deleteMany({ where: { id: { in: createdTagIds } } });
    }
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });

  it('GET /founders/:id/profile returns 2dp money strings', async () => {
    const founders = (await app.inject({ url: '/api/v1/founders', headers: auth() })).json() as {
      id: string;
    }[];
    const res = await app.inject({
      url: `/api/v1/founders/${founders[0]!.id}/profile`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.capitalBalance).toMatch(/^-?\d+\.\d{2}$/);
    expect(body.totalEquity).toMatch(/^-?\d+\.\d{2}$/);
  });

  it('GET /accounts lists exactly the seeded Chart of Accounts; /accounts/:code resolves', async () => {
    const list = await app.inject({ url: '/api/v1/accounts', headers: auth() });
    expect(list.statusCode).toBe(200);
    // ── This assertion used to be a literal, and it was wrong twice ─────
    //
    // It read `toBe(50)`, with a thirty-line running arithmetic above it
    // recording how the chart had grown: 33 after the Vendor Due round, +2
    // for the asset register's disposal accounts, +1 for Office Expenses,
    // +2 for the Add Money register, +6 for the accrual/close round, +2 for
    // FR-87's purchase returns and discounts, +4 for M12/M13. Every one of
    // those numbers was correct when written. The comment was a second
    // authority on the size of the chart, and a second authority is a thing
    // that goes stale: M12/M13 broke it once, and M10/M11's five inventory
    // accounts broke it again the same day. Both failures named a COUNT
    // rather than the account that had been added, so both cost time to
    // read.
    //
    // The number is now DERIVED from `prisma/chart-of-accounts.ts` — the
    // same list the seed writes from — so adding an account is one edit and
    // this test follows automatically. It is the same correction the
    // verification engine's header needed when it said "eight" while seven
    // checks ran.
    //
    // What this still asserts, and it is the part worth keeping: the API
    // returns EXACTLY the chart the seed defines. Not a subset (an account
    // silently filtered out of the list endpoint), not a superset (a
    // migration inserting an account the seed never declares, so a database
    // built by `migrate deploy` differs from one built by `db seed` with
    // nothing anywhere saying so).
    const codes = (list.json() as { code: string }[]).map((account) => account.code).sort();
    expect(codes).toEqual([...seededAccountCodes()].sort());

    const one = await app.inject({ url: '/api/v1/accounts/1100', headers: auth() });
    expect(one.statusCode).toBe(200);
    expect(one.json().type).toBe('ASSET');

    const missing = await app.inject({ url: '/api/v1/accounts/9999', headers: auth() });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
  });

  it('money-account lifecycle: create -> read -> rename -> archive', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/money-accounts',
      headers: auth(),
      payload: { type: 'BANK', name: 'API Integration Test Bank' },
    });
    expect(created.statusCode).toBe(201);
    const account = created.json();
    createdMoneyAccountIds.push(account.id);
    expect(account.balance).toBe('0.00');
    expect(account.archivedAt).toBeNull();

    const fetched = await app.inject({
      url: `/api/v1/money-accounts/${account.id}`,
      headers: auth(),
    });
    expect(fetched.statusCode).toBe(200);

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/money-accounts/${account.id}`,
      headers: auth(),
      payload: { name: 'API Integration Test Bank (renamed)' },
    });
    expect(renamed.statusCode).toBe(200);
    const renamedAccount = renamed.json();
    // Same identity, same balance, same type -- only the name changed.
    expect(renamedAccount.id).toBe(account.id);
    expect(renamedAccount.type).toBe(account.type);
    expect(renamedAccount.balance).toBe(account.balance);
    expect(renamedAccount.archivedAt).toBeNull();
    expect(renamedAccount.name).toBe('API Integration Test Bank (renamed)');

    const afterRename = await app.inject({
      url: `/api/v1/money-accounts/${account.id}`,
      headers: auth(),
    });
    expect(afterRename.json().name).toBe('API Integration Test Bank (renamed)');

    const invalidRename = await app.inject({
      method: 'PATCH',
      url: `/api/v1/money-accounts/${account.id}`,
      headers: auth(),
      payload: { name: '' },
    });
    expect(invalidRename.statusCode).toBe(400);

    const renameUnknown = await app.inject({
      method: 'PATCH',
      url: '/api/v1/money-accounts/00000000-0000-7000-8000-000000000000',
      headers: auth(),
      payload: { name: 'Anything' },
    });
    expect(renameUnknown.statusCode).toBe(404);

    const archived = await app.inject({
      method: 'POST',
      url: `/api/v1/money-accounts/${account.id}/archive`,
      headers: auth(),
    });
    expect(archived.statusCode).toBe(204);

    const afterArchive = await app.inject({
      url: `/api/v1/money-accounts/${account.id}`,
      headers: auth(),
    });
    expect(afterArchive.json().archivedAt).not.toBeNull();
  });

  it('a trigger-rejected posting maps to 422 and commits nothing (BR-19 end-to-end)', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/money-accounts',
      headers: auth(),
      payload: { type: 'WALLET', name: 'API Test Empty Wallet' },
    });
    const wallet = created.json();
    createdMoneyAccountIds.push(wallet.id);

    const entriesBefore = await prisma.journalEntry.count();

    // Spending from an empty wallet violates the money-location floor —
    // Trigger 3 aborts the transaction inside Postgres itself.
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/journal/expense',
      headers: auth(),
      payload: {
        categoryAccountCode: '6200',
        amount: '50.00',
        moneyAccountId: wallet.id,
        description: 'should be rejected',
      },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('INTEGRITY_RULE_VIOLATION');

    // Nothing leaked through: the rejected posting left zero rows.
    expect(await prisma.journalEntry.count()).toBe(entriesBefore);
  });

  it('an unknown moneyAccountId on a posting is a clean 404, never a 500', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/journal/income',
      headers: auth(),
      payload: {
        revenueAccountCode: '4100',
        amount: '10.00',
        moneyAccountId: '00000000-0000-7000-8000-000000000000',
      },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
  });

  it('GET /dashboard composes snapshot, equity, and runway in one response', async () => {
    const res = await app.inject({ url: '/api/v1/dashboard', headers: auth() });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.moneySnapshot.totalNetWorth).toMatch(/^-?\d+\.\d{2}$/);
    expect(body.founderEquity).toHaveLength(2);
    expect(body.runway).toHaveProperty('runwayMonths');
  });

  it('GET /journal and /timeline paginate with the standard envelope', async () => {
    const journal = await app.inject({ url: '/api/v1/journal?limit=5', headers: auth() });
    expect(journal.statusCode).toBe(200);
    expect(journal.json()).toHaveProperty('items');
    expect(journal.json()).toHaveProperty('nextCursor');

    const timeline = await app.inject({ url: '/api/v1/timeline?limit=5', headers: auth() });
    expect(timeline.statusCode).toBe(200);
    expect(timeline.json()).toHaveProperty('items');
  });

  it('GET /reports/trial-balance is balanced', async () => {
    const res = await app.inject({ url: '/api/v1/reports/trial-balance', headers: auth() });
    expect(res.statusCode).toBe(200);
    expect(res.json().balanced).toBe(true);
  });

  it('GET /reports/profit-and-loss is internally consistent and rejects an invalid range', async () => {
    const res = await app.inject({
      url: '/api/v1/reports/profit-and-loss?startDate=2020-01-01&endDate=2030-12-31',
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const pnl = res.json();
    // Self-consistency, not an absolute figure -- this shares the live dev
    // database with every other round's own accumulated history.
    expect(Number(pnl.operatingProfit)).toBeCloseTo(
      Number(pnl.totalRevenue) - Number(pnl.totalExpense),
      2,
    );
    expect(Number(pnl.netProfit)).toBeCloseTo(
      Number(pnl.operatingProfit) + Number(pnl.totalOtherIncome) - Number(pnl.totalOtherExpense),
      2,
    );
    // The sweep's own clearing account must never surface in any section.
    const allLines = [
      ...pnl.revenueLines,
      ...pnl.expenseLines,
      ...pnl.otherIncomeLines,
      ...pnl.otherExpenseLines,
    ];
    expect(allLines.some((line: { accountCode: string }) => line.accountCode === '3900')).toBe(
      false,
    );

    const invalid = await app.inject({
      url: '/api/v1/reports/profit-and-loss?startDate=2026-12-31&endDate=2026-01-01',
      headers: auth(),
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('subscription lifecycle: create -> list bundles reminderWindowDays -> read with empty renewal history -> unfunded renewal rejected', async () => {
    const { maruf } = await getSeededFounders(prisma);
    const bankAccount = await app.inject({
      method: 'POST',
      url: '/api/v1/money-accounts',
      headers: auth(),
      payload: { type: 'BANK', name: 'API Integration Test Subscription Bank' },
    });
    createdMoneyAccountIds.push(bankAccount.json().id);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/subscriptions',
      headers: auth(),
      payload: {
        name: 'API Integration Test Subscription',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: '2026-08-01',
        moneyAccountId: bankAccount.json().id,
        owningFounderId: maruf.id,
      },
    });
    expect(created.statusCode).toBe(201);
    const subscription = created.json();
    createdSubscriptionIds.push(subscription.id);
    expect(subscription.amount).toBe('500.00');
    expect(subscription.vendorId).toBeNull();
    expect(subscription.archivedAt).toBeNull();

    const list = await app.inject({ url: '/api/v1/subscriptions', headers: auth() });
    expect(list.statusCode).toBe(200);
    const listBody = list.json();
    expect(typeof listBody.reminderWindowDays).toBe('number');
    expect(listBody.items.some((s: { id: string }) => s.id === subscription.id)).toBe(true);

    const fetched = await app.inject({
      url: `/api/v1/subscriptions/${subscription.id}`,
      headers: auth(),
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().renewals).toEqual([]);

    // The money account was never funded -- guaranteed to abort, same
    // write-safety policy as this whole suite (see file header comment).
    const renewal = await app.inject({
      method: 'POST',
      url: `/api/v1/subscriptions/${subscription.id}/renew`,
      headers: auth(),
      payload: {},
    });
    expect(renewal.statusCode).toBe(422);
    expect(renewal.json().error.code).toBe('INTEGRITY_RULE_VIOLATION');
    // The RULE is asserted on the structured field, never on the sentence.
    // User-facing copy no longer carries internal rule ids — an owner reads
    // "does not have enough in it", not "BR-19 violation" — so matching the
    // message would both fail and, worse, pin the wording of copy that is
    // meant to be rewritten freely.
    expect(renewal.json().error.details.rule).toBe('BR-19');
    // The message still has to be the USEFUL one: it names the location and
    // states the shortfall, which is the entire point of the rewrite.
    expect(renewal.json().error.message).toMatch(/does not have enough in it/);
    expect(renewal.json().error.message).toContain('৳ 500');
  });

  it('tag lifecycle: create -> read -> rename -> duplicate rejected -> archive', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tags',
      headers: auth(),
      payload: { name: 'API Integration Test Tag' },
    });
    expect(created.statusCode).toBe(201);
    const tag = created.json();
    createdTagIds.push(tag.id);
    expect(tag.archivedAt).toBeNull();

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/tags',
      headers: auth(),
      payload: { name: 'API Integration Test Tag' },
    });
    expect(duplicate.statusCode).toBe(409);

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/tags/${tag.id}`,
      headers: auth(),
      payload: { name: 'API Integration Test Tag (renamed)' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().name).toBe('API Integration Test Tag (renamed)');

    const archived = await app.inject({
      method: 'POST',
      url: `/api/v1/tags/${tag.id}/archive`,
      headers: auth(),
    });
    expect(archived.statusCode).toBe(204);

    const listActiveOnly = await app.inject({ url: '/api/v1/tags', headers: auth() });
    expect(listActiveOnly.json().find((t: { id: string }) => t.id === tag.id)).toBeUndefined();

    const listWithArchived = await app.inject({
      url: '/api/v1/tags?includeArchived=true',
      headers: auth(),
    });
    expect(
      listWithArchived.json().find((t: { id: string }) => t.id === tag.id)?.archivedAt,
    ).not.toBeNull();
  });

  it('generic entity attachment: attach -> list -> detach, entityType is not a fixed enum', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/tags',
      headers: auth(),
      payload: { name: 'API Integration Attach Tag' },
    });
    const tag = created.json();
    createdTagIds.push(tag.id);

    // A deliberately made-up entityType, proving the endpoint enforces no
    // fixed enum of "real" entity types -- exactly the genericity the
    // Tags infrastructure exists for.
    const entityType = 'synthetic-integration-test-entity';
    const entityId = '00000000-0000-7000-8000-00000000ab12';

    const attached = await app.inject({
      method: 'POST',
      url: '/api/v1/tags/entities',
      headers: auth(),
      payload: { tagId: tag.id, entityType, entityId },
    });
    expect(attached.statusCode).toBe(201);
    const attachment = attached.json();
    expect(attachment.tag.name).toBe('API Integration Attach Tag');

    const duplicateAttach = await app.inject({
      method: 'POST',
      url: '/api/v1/tags/entities',
      headers: auth(),
      payload: { tagId: tag.id, entityType, entityId },
    });
    expect(duplicateAttach.statusCode).toBe(409);

    const listed = await app.inject({
      url: `/api/v1/tags/entities/${entityType}/${entityId}`,
      headers: auth(),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toHaveLength(1);
    expect(listed.json()[0].id).toBe(attachment.id);

    const detached = await app.inject({
      method: 'DELETE',
      url: `/api/v1/tags/entities/${attachment.id}`,
      headers: auth(),
    });
    expect(detached.statusCode).toBe(204);

    const afterDetach = await app.inject({
      url: `/api/v1/tags/entities/${entityType}/${entityId}`,
      headers: auth(),
    });
    expect(afterDetach.json()).toHaveLength(0);
  });
});
