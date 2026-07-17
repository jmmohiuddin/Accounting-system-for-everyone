import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { generateId } from '../../src/lib/id.js';
import { computeMoneyAccountBalance } from '../../src/verification/balance-utils.js';
import { runLedgerVerification } from '../../src/verification/ledger-verification.js';
import {
  checkDeferredConstraintsNow,
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Stress Test — posts 100, 1,000, and 10,000 journal entries and verifies
 * three things at each volume: it completes, the Ledger Verification
 * Engine still reports a clean PASS at that scale, and the resulting money
 * balance exactly matches the analytically-expected total (no drift).
 *
 * Uses createMany for both entries and lines (not the one-row-at-a-time
 * insertJournalEntry/insertJournalLine helpers used everywhere else in
 * this test suite) — deliberately, so this measures something closer to
 * real bulk-posting throughput and so 10,000 entries doesn't mean 20,000+
 * sequential network round trips. Postgres still fires every row-level
 * trigger once per row within a multi-row INSERT, so trigger correctness
 * under createMany is exactly as real as under individual inserts.
 *
 * Skipped by default — set RUN_STRESS_TESTS=1 to include it in a run.
 * This is deliberately excluded from routine `npm test`: posting and then
 * verifying 10,000+ entries is slow by design (that's the point of a
 * stress test) and would make every routine test run pay that cost.
 */

const dbAvailable = await isLiveDatabaseAvailable();
const stressRequested = process.env.RUN_STRESS_TESTS === '1';

async function postBulkRevenueEntries(
  tx: Prisma.TransactionClient,
  count: number,
  founderId: string,
  bankAccountId: string,
  revenueAccountId: string,
  moneyAccountId: string,
): Promise<number> {
  const entries = Array.from({ length: count }, () => ({
    id: generateId(),
    entryType: 'REVENUE' as const,
    entryDate: new Date(),
    createdByFounderId: founderId,
    referenceNumber: '', // Trigger 6 overwrites this unconditionally on every row.
  }));
  await tx.journalEntry.createMany({ data: entries });

  const lines = entries.flatMap((entry) => [
    {
      id: generateId(),
      journalEntryId: entry.id,
      accountId: bankAccountId,
      debit: '1.00',
      moneyAccountId,
    },
    { id: generateId(), journalEntryId: entry.id, accountId: revenueAccountId, credit: '1.00' },
  ]);
  await tx.journalLine.createMany({ data: lines });

  return entries.length;
}

describe.skipIf(!dbAvailable || !stressRequested)('Stress Test', () => {
  it.each([100, 1_000, 10_000])(
    'posts %i journal entries with no integrity failure and no balance drift',
    async (volume) => {
      await withRollback(
        async (tx) => {
          const { maruf } = await getSeededFounders(tx);
          const bank = await getSeededAccount(tx, '1100');
          const revenue = await getSeededAccount(tx, '4100');
          const money = await createTestMoneyAccount(tx, { name: `Stress Test ${volume}` });

          const insertStart = performance.now();
          const posted = await postBulkRevenueEntries(
            tx,
            volume,
            maruf.id,
            bank.id,
            revenue.id,
            money.id,
          );
          const insertMs = performance.now() - insertStart;

          const constraintStart = performance.now();
          await checkDeferredConstraintsNow(tx);
          const constraintMs = performance.now() - constraintStart;

          const verifyStart = performance.now();
          const report = await runLedgerVerification(tx);
          const verifyMs = performance.now() - verifyStart;

          const balance = await computeMoneyAccountBalance(tx, money.id);

          // eslint-disable-next-line no-console -- stress results are meant to be read, not asserted blind
          console.log(
            `[stress ${volume}] insert=${insertMs.toFixed(0)}ms constraints=${constraintMs.toFixed(0)}ms ` +
              `verify=${verifyMs.toFixed(0)}ms throughput=${(volume / (insertMs / 1000)).toFixed(0)} entries/sec`,
          );

          expect(posted).toBe(volume);
          expect(report.summary.overallStatus).toBe('PASS');
          expect(report.summary.fail).toBe(0);
          expect(balance.consistent).toBe(true);
          expect(balance.value.toFixed(2)).toBe(volume.toFixed(2));
        },
        { timeoutMs: 60_000 },
      );
    },
    120_000,
  );
});
