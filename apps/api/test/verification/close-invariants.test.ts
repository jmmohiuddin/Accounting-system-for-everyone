import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { generateId } from '../../src/lib/id.js';
import { runLedgerVerification } from '../../src/verification/ledger-verification.js';
import type { CheckResult } from '../../src/verification/types.js';
import {
  bypassTriggersForTest,
  getSeededAccount,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import { makeCloseService } from '../services/close-service/close-fixture.js';
import {
  IN_SEPTEMBER,
  seedSeptemberLedger,
  settleReviewSteps,
} from '../services/close-service/september-ledger.js';

/**
 * INV-09 and INV-15, wired into the Ledger Verification Engine (R-08: no
 * engine ships without its invariant in the verification engine).
 *
 * Every negative case below MANUFACTURES the corrupt state under
 * `bypassTriggersForTest`, exactly as the rest of the Financial Invariant
 * Test Suite does. That is not a shortcut — these states are, by design,
 * impossible to write through any supported path (Trigger 10 refuses every
 * posting into a closed period), and a check that has never been shown to
 * FAIL on a real violation has not been shown to work at all.
 *
 * The engine deliberately shares no code with the production balance path
 * (A4), so these checks re-derive every figure from raw SQL. That is why
 * they can catch a bug in the close engine rather than agreeing with it.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function find(checks: CheckResult[], id: string): CheckResult {
  const check = checks.find((c) => c.id === id);
  if (!check) throw new Error(`Verification check "${id}" is not registered`);
  return check;
}

/** A balanced two-line entry inserted with every trigger disabled — the
 * only way to put a row inside a period the database has already sealed. */
async function forgeEntry(
  tx: Prisma.TransactionClient,
  founderId: string,
  lines: { code: string; debit?: string; credit?: string }[],
): Promise<void> {
  await bypassTriggersForTest(tx);
  const entry = await tx.journalEntry.create({
    data: {
      id: generateId(),
      entryType: 'EXPENSE',
      entryDate: IN_SEPTEMBER,
      createdByFounderId: founderId,
      referenceNumber: `JE-2026-${Math.floor(Math.random() * 900000 + 100000)}`,
      reason: 'Manufactured corruption — test only',
    },
  });
  for (const line of lines) {
    const account = await getSeededAccount(tx, line.code);
    await tx.journalLine.create({
      data: {
        id: generateId(),
        journalEntryId: entry.id,
        accountId: account.id,
        debit: line.debit ?? 0,
        credit: line.credit ?? 0,
      },
    });
  }
}

/** Seeds September, closes it correctly, and locks it. Everything after
 * this point in a test is deliberate corruption. */
async function closeAndLockSeptember(tx: Prisma.TransactionClient) {
  const seeded = await seedSeptemberLedger(tx);
  const close = makeCloseService(tx);
  await close.startClose(seeded.period.id, seeded.marufId);
  await settleReviewSteps(close, seeded.period.id, seeded.marufId);
  await close.postClosingEntries(seeded.period.id, seeded.marufId);
  await close.lockPeriod(seeded.period.id, seeded.marufId);
  return seeded;
}

describe.runIf(dbAvailable)('INV-15 — temporary accounts are zero after a close', () => {
  it('PASSES on a correctly closed period', async () => {
    await withRollback(async (tx) => {
      await closeAndLockSeptember(tx);
      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status, check.message).toBe('PASS');
    });
  });

  it('DETECTS an expense balance that survived the close', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);

      // Balanced, so INV-03 and BR-01 both stay satisfied — the ONLY thing
      // wrong with this row is that it puts a live expense balance inside a
      // period that has been closed. That isolation is the point: a check
      // that only fires when several invariants break at once is not a
      // check for this one.
      await forgeEntry(tx, marufId, [
        { code: '5100', debit: '1000.00' },
        { code: '1100', credit: '1000.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('5100');
      expect(check.message).toContain('1000.00');
    });
  });

  it('DETECTS a revenue balance that survived the close', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);
      await forgeEntry(tx, marufId, [
        { code: '1100', debit: '2500.00' },
        { code: '4100', credit: '2500.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('4100');
    });
  });

  it('DETECTS a gain on asset disposal that survived the close', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);

      // 7100 Gain on Asset Disposal used to be typed `OTHER`, a sixth
      // account type this chart no longer has (TRD §4.3). While it was
      // OTHER it sat outside every set that mattered: the close swept only
      // REVENUE and EXPENSE, so the gain was never closed; INV-15 swept the
      // same two types, so nothing ever noticed; and INV-09 re-derived net
      // income the close's way, so it PASSED on books whose own Income
      // Statement reported a larger profit than equity had received. The
      // stranded balance then rode forward into the next year and
      // compounded, understating equity permanently.
      //
      // Typed REVENUE, the gain is inside the swept set and this forged
      // balance is caught. That is the reclassification, stated as a check
      // that can fail.
      await forgeEntry(tx, marufId, [
        { code: '1100', debit: '20000.00' },
        { code: '7100', credit: '20000.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('7100');
      expect(check.message).toContain('20000.00');
    });
  });

  it('DETECTS a drawings balance that survived the close, found by ROLE not by code', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);
      // 3110 carries systemRole OWNER_DRAWINGS. It is EQUITY-typed, so a
      // check that swept only REVENUE and EXPENSE types would miss it
      // entirely — which is exactly why the query asks for the role.
      await forgeEntry(tx, marufId, [
        { code: '3110', debit: '5000.00' },
        { code: '1100', credit: '5000.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('3110');
    });
  });

  it('DETECTS a balance stranded in Income Summary, and says so in its own words', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);
      // 3900 is neither revenue, expense, nor drawings — it is the clearing
      // account. TR-CLO-01 singles this out because a close with a stranded
      // clearing balance passes every other check and is still wrong.
      await forgeEntry(tx, marufId, [
        { code: '3900', debit: '750.00' },
        { code: '1100', credit: '750.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('Income Summary did not clear');
      expect(check.message).toContain('3900');
    });
  });

  it('is silent about an OPEN period, whose temporary accounts are supposed to carry balances', async () => {
    await withRollback(async (tx) => {
      // The full September ledger, never closed. Revenue and expense
      // balances are live and correct. Asserting zero here would fail every
      // period that has not been closed yet, which is most of them.
      await seedSeptemberLedger(tx);
      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'temporary-accounts-zero-after-close');
      expect(check.status).toBe('PASS');
      expect(check.message).toContain('No fiscal period has been closed yet');
    });
  });
});

describe.runIf(dbAvailable)('INV-09 — retained earnings roll-forward', () => {
  it('PASSES on a correctly closed period WITH a non-zero distribution', async () => {
    await withRollback(async (tx) => {
      await closeAndLockSeptember(tx);
      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'retained-earnings-roll-forward');
      expect(check.status, check.message).toBe('PASS');
    });
  });

  it('would REJECT the inverted statement of the identity — the direction is the whole check', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);

      // September's true position: net income 150,000.00, distributions
      // 40,000.00. The CORRECT identity is
      //     ΔRE = Net Income − Distributions = 110,000.00
      // The inverted misstatement an earlier draft of the project documents
      // carried — "net income equals the change in retained earnings less
      // distributions" — rearranges to
      //     ΔRE = Net Income + Distributions = 190,000.00
      //
      // So forge exactly the extra 80,000.00 that makes ΔRE 190,000.00. A
      // check written the inverted way would now report PASS. Ours must
      // report FAIL, and this is the only test shape that can tell the two
      // apart — with a zero distribution both statements give the same
      // number and the test proves nothing.
      await forgeEntry(tx, marufId, [
        { code: '1100', debit: '80000.00' },
        { code: '3300', credit: '80000.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'retained-earnings-roll-forward');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('190000.00');
      expect(check.message).toContain('110000.00');
    });
  });

  it('DETECTS retained earnings moved by the wrong amount in either direction', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);
      await forgeEntry(tx, marufId, [
        { code: '3300', debit: '1.00' },
        { code: '1100', credit: '1.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'retained-earnings-roll-forward');
      expect(check.status).toBe('FAIL');
      // Off by exactly one taka — the check is exact, not tolerant.
      expect(check.message).toContain('off by -1.00');
    });
  });

  it('DETECTS a distribution recorded after the close, which changes the identity', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await closeAndLockSeptember(tx);
      // A withdrawal debited to the owner's drawings account, never swept.
      // Distributions become 45,000.00 while ΔRE stays 110,000.00, so the
      // identity now demands 105,000.00.
      await forgeEntry(tx, marufId, [
        { code: '3110', debit: '5000.00' },
        { code: '1100', credit: '5000.00' },
      ]);

      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'retained-earnings-roll-forward');
      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('105000.00');
    });
  });

  it('is silent while no period has been closed', async () => {
    await withRollback(async (tx) => {
      await seedSeptemberLedger(tx);
      const report = await runLedgerVerification(tx);
      const check = find(report.checks, 'retained-earnings-roll-forward');
      expect(check.status).toBe('PASS');
      expect(check.message).toContain('No fiscal period has been closed yet');
    });
  });
});
