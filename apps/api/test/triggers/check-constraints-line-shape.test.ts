import { describe, expect, it } from 'vitest';
import {
  bypassTriggersForTest,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * CHECK constraints — invariant INV-04, Document 3 §6.1.
 *
 * Filed under `test/triggers/` because these are the same kind of thing the
 * trigger suites cover: an integrity rule the DATABASE enforces, tested by
 * provoking it rather than by reading the schema.
 *
 * ── Why these exist ─────────────────────────────────────────────────────
 *
 * The database had zero check constraints on any table. `validateLines()` in
 * the posting service rejected all three malformed shapes below, and that is
 * application code — it protects the paths that go through it and nothing
 * else. An import, a hand-run correction, a future engine, or the accrual
 * backfill could each have written a line the ledger cannot interpret.
 *
 * Principle A3: an invariant enforceable by a database constraint is
 * enforced by one; service validation is defence in depth, not the
 * authority.
 *
 * ── Why this suite bypasses the triggers ────────────────────────────────
 *
 * `bypassTriggersForTest` sets `session_replication_role = replica`, which
 * disables TRIGGERS. It does NOT disable CHECK constraints — and that
 * asymmetry is the point of testing it this way. Suspending every trigger
 * and finding these still refuse proves the guarantee survives the exact
 * situation it exists for: a writer that has stepped around the normal path.
 */
describe.runIf(dbAvailable)('CHECK constraints — journal line shape (INV-04)', () => {
  /** Attempts one line and reports whether the database refused it. */
  async function accepted(
    debit: string,
    credit: string,
    { withTriggers = true }: { withTriggers?: boolean } = {},
  ): Promise<boolean> {
    let ok = false;
    try {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        const expense = await getSeededAccount(tx, '6900');
        if (!withTriggers) await bypassTriggersForTest(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: f.all[0]!.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: expense.id,
          debit,
          credit,
        });
        ok = true;
      });
    } catch {
      ok = false;
    }
    return ok;
  }

  it('rejects a NEGATIVE amount', async () => {
    // A negative debit is not a credit. It is a number that makes every
    // balance derived from it wrong, silently, in a direction nobody checks.
    expect(await accepted('-500.00', '0')).toBe(false);
    expect(await accepted('0', '-500.00')).toBe(false);
  });

  it('rejects a line carrying a value on BOTH sides', async () => {
    // The instructive case: 700/700 BALANCES within itself, so Trigger 1
    // (BR-01) has nothing to object to and the entry containing it passes
    // every other check while meaning nothing. A compound entry is several
    // LINES (AC-062), never one line facing both ways.
    expect(await accepted('700.00', '700.00')).toBe(false);
  });

  it('rejects a line carrying NEITHER side', async () => {
    expect(await accepted('0', '0')).toBe(false);
  });

  it('accepts a well-formed line on either side', async () => {
    // The constraint must not be so eager that it blocks ordinary work —
    // a rule that rejects valid input is not a stricter rule, it is a bug.
    expect(await accepted('500.00', '0')).toBe(true);
    expect(await accepted('0', '500.00')).toBe(true);
  });

  it('still refuses when every TRIGGER is suspended', async () => {
    // The guarantee that matters. `session_replication_role = replica`
    // disables triggers and not check constraints, so this is the closest
    // reachable simulation of a writer that has gone around the posting
    // service entirely — an import, a migration, a psql session.
    expect(await accepted('-500.00', '0', { withTriggers: false })).toBe(false);
    expect(await accepted('700.00', '700.00', { withTriggers: false })).toBe(false);
    expect(await accepted('0', '0', { withTriggers: false })).toBe(false);
  });
});
