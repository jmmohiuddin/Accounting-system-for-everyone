import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaFounderRepository } from '../../../src/repositories/founder-repository/founder.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Point-in-time balances (TR §5.2, closing part of AUD-28).
 *
 * Every balance method now accepts an optional `asOf`. These tests exist to
 * pin down the two things that are easy to get subtly wrong and impossible
 * to notice afterwards:
 *
 *   - the boundary is INCLUSIVE ("as of 30 June" includes 30 June), and
 *   - the filter is on `entryDate`, the business-effective date, NOT on
 *     `serverCreatedAt` — a June report must contain a June entry that was
 *     recorded in July.
 *
 * Hand-computed expectations throughout (rule R-07).
 */
function engine(tx: Prisma.TransactionClient) {
  return new BalanceEngineImpl(
    new PrismaAccountRepository(tx),
    new PrismaMoneyAccountRepository(tx),
    new PrismaFounderRepository(tx),
    new PrismaJournalLineRepository(tx),
  );
}

/** Three capital contributions into one money location, on three dates:
 *   2026-07-10  +1,000.00   → running 1,000.00
 *   2026-08-10  +  250.00   → running 1,250.00
 *   2026-09-10  +  500.00   → running 1,750.00 */
async function buildTimeline(tx: Prisma.TransactionClient) {
  const f = await getSeededFounders(tx);
  const bankGl = await getSeededAccount(tx, '1100');
  const capital = await getSeededAccount(tx, '3100');
  const money = await createTestMoneyAccount(tx, { name: 'AsOf Test Bank' });

  for (const [date, amount] of [
    ['2026-07-10', '1000.00'],
    ['2026-08-10', '250.00'],
    ['2026-09-10', '500.00'],
  ] as const) {
    const entry = await insertJournalEntry(tx, {
      entryType: 'CAPITAL_CONTRIBUTION',
      entryDate: new Date(date),
      createdByFounderId: f.all[0]!.id,
    });
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: bankGl.id,
      debit: amount,
      moneyAccountId: money.id,
    });
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: capital.id,
      credit: amount,
      founderId: f.all[0]!.id,
    });
  }

  return { money, capital, founderId: f.all[0]!.id };
}

describe.runIf(dbAvailable)('BalanceEngine — point-in-time (asOf)', () => {
  it('slices a money-location balance at each point in the timeline', async () => {
    await withRollback(async (tx) => {
      const { money } = await buildTimeline(tx);
      const be = engine(tx);

      expect((await be.getMoneyAccountBalance(money.id, new Date('2026-07-09'))).toFixed(2)).toBe(
        '0.00',
      );
      // Inclusive boundary: the 10th includes the entry dated the 10th.
      expect((await be.getMoneyAccountBalance(money.id, new Date('2026-07-10'))).toFixed(2)).toBe(
        '1000.00',
      );
      expect((await be.getMoneyAccountBalance(money.id, new Date('2026-08-09'))).toFixed(2)).toBe(
        '1000.00',
      );
      expect((await be.getMoneyAccountBalance(money.id, new Date('2026-08-10'))).toFixed(2)).toBe(
        '1250.00',
      );
      expect((await be.getMoneyAccountBalance(money.id, new Date('2026-12-31'))).toFixed(2)).toBe(
        '1750.00',
      );
    });
  });

  it('omitting asOf means "as of now" — the pre-existing behaviour, unchanged', async () => {
    await withRollback(async (tx) => {
      const { money } = await buildTimeline(tx);
      const be = engine(tx);
      const withoutAsOf = await be.getMoneyAccountBalance(money.id);
      const farFuture = await be.getMoneyAccountBalance(money.id, new Date('2099-01-01'));
      expect(withoutAsOf.toFixed(2)).toBe(farFuture.toFixed(2));
      expect(withoutAsOf.toFixed(2)).toBe('1750.00');
    });
  });

  it('slices an ACCOUNT balance, honouring the credit-normal sign convention', async () => {
    await withRollback(async (tx) => {
      const { capital } = await buildTimeline(tx);
      const be = engine(tx);
      // 3100 Founder Capital is EQUITY — credit-normal, so a credit balance
      // reports POSITIVE. A sign error here would report -1250.00.
      expect((await be.getAccountBalance(capital.id, new Date('2026-08-10'))).toFixed(2)).toBe(
        '1250.00',
      );
      expect((await be.getAccountBalance(capital.id, new Date('2026-07-09'))).toFixed(2)).toBe(
        '0.00',
      );
    });
  });

  it('slices founder equity — the partial-period opening AUD-28 says is missing', async () => {
    await withRollback(async (tx) => {
      const { founderId } = await buildTimeline(tx);
      const be = engine(tx);
      const atJuly = await be.getFounderEquity(founderId, new Date('2026-07-31'));
      const atAugust = await be.getFounderEquity(founderId, new Date('2026-08-31'));
      expect(atJuly.capitalBalance.toFixed(2)).toBe('1000.00');
      expect(atAugust.capitalBalance.toFixed(2)).toBe('1250.00');
    });
  });

  it('slices trial-balance totals, and they stay balanced at every point', async () => {
    await withRollback(async (tx) => {
      await buildTimeline(tx);
      const be = engine(tx);
      for (const date of ['2026-07-10', '2026-08-10', '2026-09-10']) {
        const totals = await be.getTrialBalanceTotals(new Date(date));
        // A trial balance sliced at a date must still balance. If `asOf`
        // filtered lines rather than entries it could cut an entry in half
        // and this would fail — which is why it is asserted at every point,
        // not just the last.
        expect(totals.balanced).toBe(true);
      }
    });
  });

  it('filters on entryDate, NOT serverCreatedAt', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const capital = await getSeededAccount(tx, '3100');
      const money = await createTestMoneyAccount(tx, { name: 'Backdated Bank' });

      // Recorded NOW (serverCreatedAt is server-assigned and always now),
      // but business-effective in the past.
      const entry = await insertJournalEntry(tx, {
        entryType: 'CAPITAL_CONTRIBUTION',
        entryDate: new Date('2026-07-05'),
        createdByFounderId: f.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bankGl.id,
        debit: '400.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: capital.id,
        credit: '400.00',
        founderId: f.all[0]!.id,
      });

      const be = engine(tx);
      // Included in a July report even though it was recorded today. Were
      // this filtering on serverCreatedAt it would report 0.00.
      expect((await be.getMoneyAccountBalance(money.id, new Date('2026-07-31'))).toFixed(2)).toBe(
        '400.00',
      );
    });
  });
});
