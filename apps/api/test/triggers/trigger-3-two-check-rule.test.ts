import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  bypassTriggersForTest,
  createTestMoneyAccount,
  getFounderEquityAccounts,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  prisma,
  withRollback,
} from '../helpers/db-test.js';
import { generateId } from '../../src/lib/id.js';
import { runSerializableWrite } from '../../src/repositories/shared/serializable-write.js';

/**
 * Trigger 3 — The Two-Check Rule (BR-19, WD-02, BR-25). Immediate trigger
 * on journal_lines; every sub-rule is exercised as its own group: (a) the
 * money location floor (applies to every entry type), (b) the Profit
 * Withdrawal floor, (c) the Capital Return capped-formula, plus the
 * explicit Loss Allocation exemption the trigger's own comment calls out.
 */

const dbAvailable = await isLiveDatabaseAvailable();

// ── Helpers used only by the committing double-withdrawal race below ─────

/**
 * A one-shot N-party barrier. Both racing transactions have already issued
 * at least one statement (so PostgreSQL has taken each one's SERIALIZABLE
 * snapshot) by the time they arrive here, and neither proceeds to its first
 * WRITE until the other has arrived — that is what makes the race a race
 * rather than two transactions that happened to be started near each other.
 *
 * The safety timer exists so that a racer failing BEFORE it reaches the
 * barrier can never leave the other one parked forever; it is a deadlock
 * guard, not part of the synchronisation.
 */
function createBarrier(parties: number, safetyTimeoutMs = 2_000) {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const timer = setTimeout(() => release(), safetyTimeoutMs);
  timer.unref?.();
  return async function arriveAndWait(): Promise<void> {
    arrived += 1;
    if (arrived >= parties) {
      clearTimeout(timer);
      release();
    }
    await gate;
  };
}

/**
 * The two ACCEPTABLE ways for the losing withdrawal to fail:
 *   P0003 — Trigger 3(a) itself rejected it (BR-19 money-location floor).
 *   40001 — PostgreSQL's Serializable Snapshot Isolation aborted it
 *           (`serialization_failure`), which Prisma also surfaces as its
 *           own typed `P2034` write-conflict code depending on the path.
 * Anything else (a null-constraint blow-up, a deadlock, a timeout, an
 * assertion error) means the race was NOT arbitrated by the ledger's own
 * integrity machinery, and the test must fail loudly rather than accept it.
 */
function postgresErrorCodeOf(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;

  // Raw path — Prisma exposes the ERRCODE structurally.
  const metaCode = (error as { meta?: { code?: unknown } }).meta?.code;
  if (typeof metaCode === 'string' && /^[0-9A-Z]{5}$/.test(metaCode)) return metaCode;

  // ORM path — the ERRCODE is inside the serialized ConnectorError.
  const fromConnectorError = /code: "([0-9A-Z]{5})"/.exec(error.message);
  if (fromConnectorError) return fromConnectorError[1];
  const fromRawMessage = /Code: `([0-9A-Z]{5})`/.exec(error.message);
  if (fromRawMessage) return fromRawMessage[1];

  // Prisma's own typed rendering of a 40001 serialization failure.
  if ((error as { code?: unknown }).code === 'P2034') return '40001';

  return undefined;
}

describe.skipIf(!dbAvailable)('Trigger 3 — Two-Check Rule', () => {
  describe('(a) money location floor — BR-19', () => {
    it('positive: draining a money account exactly to zero succeeds', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const expense = await getSeededAccount(tx, '6100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '500.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '500.00',
        });

        const spend = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: spend.id,
          accountId: expense.id,
          debit: '500.00',
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: spend.id,
            accountId: bank.id,
            credit: '500.00',
            moneyAccountId: money.id,
          }),
        ).resolves.toBeDefined();
      });
    });

    it('negative: draining one paisa past zero fails with BR-19', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const capital = await getSeededAccount(tx, '3100');
        const bank = await getSeededAccount(tx, '1100');
        const expense = await getSeededAccount(tx, '6100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '500.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '500.00',
        });

        const spend = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: spend.id,
          accountId: expense.id,
          debit: '500.01',
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: spend.id,
            accountId: bank.id,
            credit: '500.01',
            moneyAccountId: money.id,
          }),
        ).rejects.toThrow(/BR-19/);
      });
    });

    it('boundary: applies uniformly regardless of entry type', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const money = await createTestMoneyAccount(tx);
        const bank = await getSeededAccount(tx, '1100');

        // No prior funding at all — even a TRANSFER out of an empty money
        // account must be rejected; the floor is entry-type-agnostic.
        const entry = await insertJournalEntry(tx, {
          entryType: 'TRANSFER',
          createdByFounderId: maruf.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: entry.id,
            accountId: bank.id,
            credit: '1.00',
            moneyAccountId: money.id,
          }),
        ).rejects.toThrow(/BR-19/);
      });
    });

    it('concurrency: independent money accounts in concurrent transactions enforce their own floor without cross-contamination', async () => {
      // The WEAKER of this group's two concurrency properties, kept because
      // it is cheap and needs no committed data: concurrent transactions
      // each see and enforce their OWN floor correctly under SERIALIZABLE
      // isolation, with no leakage between them. It deliberately does not
      // prove that two transactions fighting over the SAME money location
      // can never both win — that requires committed setup data, and is
      // proved by the next test.
      const attemptOverdraft = () =>
        withRollback(async (tx) => {
          const { maruf } = await getSeededFounders(tx);
          const money = await createTestMoneyAccount(tx);
          const bank = await getSeededAccount(tx, '1100');
          const entry = await insertJournalEntry(tx, {
            entryType: 'TRANSFER',
            createdByFounderId: maruf.id,
          });
          return insertJournalLine(tx, {
            journalEntryId: entry.id,
            accountId: bank.id,
            credit: '1.00',
            moneyAccountId: money.id,
          });
        });

      const outcomes = await Promise.allSettled([attemptOverdraft(), attemptOverdraft()]);
      expect(outcomes.every((o) => o.status === 'rejected')).toBe(true);
      for (const o of outcomes) {
        if (o.status === 'rejected') expect(String(o.reason)).toMatch(/BR-19/);
      }
    });

    it('concurrency: two COMMITTING transactions racing to overdraw the SAME money location — exactly one wins, the location never goes negative', async () => {
      // ═══════════════════════════════════════════════════════════════════
      // Phase 1 acceptance criterion #3 — the concurrent same-money-location
      // double-withdrawal race, and the only test in this repository that
      // COMMITS. It has to: a shared-row race cannot be manufactured inside
      // withRollback, because a balance that is never committed is never
      // visible to the other transaction. Two uncommitted transactions
      // cannot fight over a row that, from each one's point of view, only it
      // can see. So the starting balance is committed for real, the race is
      // run against the real ledger, and every row this test wrote is
      // removed again in the `finally` block.
      //
      // The scenario: one money location holds exactly 1,000.00. Two
      // transactions each withdraw 700.00 — individually fine, together a
      // 1,400.00 overdraft. Exactly one must win. The other must be rejected
      // by P0003 (Trigger 3(a), BR-19) or 40001 (PostgreSQL's SSI
      // serialization_failure). What must NEVER happen is both committing.
      //
      // Both racers post through runSerializableWrite — the exact production
      // Unit-of-Work wrapper (repositories/shared/serializable-write.ts),
      // trailing SET CONSTRAINTS ALL IMMEDIATE / ALL DEFERRED included — so
      // the write path under test is the real one. That pair matters here
      // specifically: it forces the deferred triggers to be evaluated INSIDE
      // the transaction, where a violation surfaces as a throw this test can
      // classify, rather than at COMMIT, where Prisma logs the failure and
      // resolves anyway (see serializable-write.ts's header).
      //
      // ── Why the two journal ENTRIES are pre-created in the fixture ──────
      //
      // Trigger 6 assigns every journal entry its reference number by
      // UPDATEing the single reference_number_counters row for the year.
      // That row is a global write point for the entire ledger, and it has
      // two consequences that shape this test:
      //
      //   1. It would decide the race before Trigger 3 ever saw it. The
      //      second transaction blocks on that row at its journal_entries
      //      INSERT and is aborted with 40001 the moment the first commits —
      //      so it never inserts a line for the money floor to inspect.
      //      Verified: with both racers creating their own entries, the loser
      //      failed on the counter every single run. That outcome is
      //      technically acceptable (it is one of the two allowed codes) but
      //      it tests Trigger 6, not Trigger 3.
      //
      //   2. COMMITTING a counter change is not safe in a shared test
      //      database. `INSERT ... ON CONFLICT DO UPDATE` against a row that
      //      a committed transaction has touched since your snapshot is a
      //      first-updater-wins conflict, so every OTHER test file with an
      //      open SERIALIZABLE transaction that later posts an entry dies
      //      with 40001. Measured: it broke 8–12 unrelated tests per run,
      //      in a different set of files each time.
      //
      // So the fixture creates all three journal entries up front with
      // triggers suspended (bypassTriggersForTest — the same sanctioned
      // test-only mechanism the Financial Invariant Suite uses), supplying
      // well-formed reference numbers by hand. The counter is never read and
      // never written by this test. What the two racing transactions then do
      // is exactly the contended part: insert the money-moving journal lines,
      // with every trigger live, through the production Unit of Work. The
      // race is arbitrated on journal_lines, which is where BR-19 lives.
      //
      // ── What the arbitration actually turns out to be ───────────────────
      //
      // OBSERVED, 2026-08-17 (PostgreSQL 16 / Prisma 5.22, six consecutive
      // runs): both racers read 1,000.00, and the loser is rejected with
      // 40001 every time — never P0003. That is the correct outcome and it
      // is worth understanding rather than glossing over. Trigger 3 CANNOT
      // catch this race on its own: it re-derives the balance with
      // `SELECT SUM(debit) - SUM(credit) FROM journal_lines WHERE
      // money_account_id = …`, and each transaction's SERIALIZABLE snapshot
      // hides the other's uncommitted line. Both therefore compute
      // 1000 − 700 = 300, both pass the floor, and it is SSI — detecting the
      // read/write antidependency cycle the two of them formed over
      // journal_lines — that aborts the second one.
      //
      // So BR-19 is a per-snapshot rule, and SERIALIZABLE isolation is what
      // makes it a system-wide guarantee. Removing either one reintroduces
      // the double-withdrawal. Both error codes stay accepted below on
      // purpose: which one arbitrates is an implementation detail free to
      // change (a racer that starts after the other commits would legitimately
      // get P0003), while the invariant asserted here — one winner, never a
      // negative money location — must not.
      // ═══════════════════════════════════════════════════════════════════

      const STARTING_BALANCE = '1000.00';
      const WITHDRAWAL = '700.00'; // 2 × 700 > 1000 — only one can survive
      const SURVIVING_BALANCE = '300.00';

      // Everything this test commits, tracked so the cleanup can undo it
      // even if an assertion above it throws.
      const moneyAccountId = generateId();
      const fundEntryId = generateId();
      const withdrawalEntryIds = [generateId(), generateId()] as const;
      const allEntryIds = [fundEntryId, ...withdrawalEntryIds];

      // Read before anything is written; re-checked after cleanup, below.
      const year = new Date().getUTCFullYear();
      const counterAtStart = await prisma.referenceNumberCounter.findUnique({ where: { year } });

      try {
        // ── Fixture (COMMITTED, triggers suspended) ─────────────────────
        const fixture = await prisma.$transaction(async (tx) => {
          await bypassTriggersForTest(tx);

          const { maruf } = await getSeededFounders(tx);
          const bank = await getSeededAccount(tx, '1100');
          const capital = await getSeededAccount(tx, '3100');
          const expense = await getSeededAccount(tx, '6100');

          await tx.moneyAccount.create({
            data: { id: moneyAccountId, type: 'BANK', name: `BR-19 race ${moneyAccountId}` },
          });

          // Hand-assigned, because Trigger 6 is suspended in here. Still
          // JE-YYYY-NNNNNN, so the Ledger Verification Engine's
          // reference-numbers-valid check keeps passing for as long as these
          // rows exist. The 9xxxxx band is chosen so it cannot collide with a
          // counter-issued number: the counter starts at 000001 and would
          // have to have issued 900,000 entries in one year to reach it.
          const band = 900_000 + Math.floor(Math.random() * 90_000);
          const referenceNumbers = allEntryIds.map((_, i) => `JE-${year}-${band + i}`);

          await tx.journalEntry.create({
            data: {
              id: fundEntryId,
              entryType: 'CAPITAL_CONTRIBUTION',
              entryDate: new Date(),
              createdByFounderId: maruf.id,
              referenceNumber: referenceNumbers[0],
            },
          });
          await insertJournalLine(tx, {
            journalEntryId: fundEntryId,
            accountId: bank.id,
            debit: STARTING_BALANCE,
            moneyAccountId,
          });
          await insertJournalLine(tx, {
            journalEntryId: fundEntryId,
            accountId: capital.id,
            credit: STARTING_BALANCE,
          });

          // The two withdrawal entries, deliberately line-less for now: an
          // entry with no lines has zero debits and zero credits, so it is
          // balanced and BR-01 has nothing to object to while it waits.
          for (const [i, id] of withdrawalEntryIds.entries()) {
            await tx.journalEntry.create({
              data: {
                id,
                entryType: 'EXPENSE',
                entryDate: new Date(),
                createdByFounderId: maruf.id,
                referenceNumber: referenceNumbers[i + 1],
                reason: `concurrent withdrawal ${i === 0 ? 'A' : 'B'}`,
              },
            });
          }

          return { bankAccountId: bank.id, expenseAccountId: expense.id };
        });

        // ── The race ────────────────────────────────────────────────────
        const bothSnapshotsOpen = createBarrier(2);
        // Recorded INSIDE each transaction, before either writes anything.
        // If both racers read the same untouched 1,000.00, the two snapshots
        // were provably open at the same time. Collected rather than
        // asserted in place, so an assertion failure inside a transaction
        // can never be mistaken for one of the two acceptable race outcomes.
        const balancesSeenByRacers: string[] = [];

        const withdraw = (entryId: string) =>
          runSerializableWrite(
            prisma,
            (tx) => tx,
            async (tx) => {
              // Reading the contended balance first is what establishes the
              // read/write dependency on journal_lines that SSI needs in
              // order to detect the conflict at all — and it is exactly what
              // Trigger 3 will itself do a moment later.
              const seen = await tx.$queryRaw<{ balance: string }[]>`
                SELECT COALESCE(SUM(debit) - SUM(credit), 0)::text AS balance
                  FROM journal_lines
                 WHERE money_account_id = ${moneyAccountId}::uuid`;
              balancesSeenByRacers.push(new Prisma.Decimal(seen[0]?.balance ?? 'NaN').toFixed(2));

              await bothSnapshotsOpen();

              await insertJournalLine(tx, {
                journalEntryId: entryId,
                accountId: fixture.expenseAccountId,
                debit: WITHDRAWAL,
              });
              await insertJournalLine(tx, {
                journalEntryId: entryId,
                accountId: fixture.bankAccountId,
                credit: WITHDRAWAL,
                moneyAccountId,
              });
              return entryId;
            },
          );

        const outcomes = await Promise.allSettled(withdrawalEntryIds.map(withdraw));

        // ── The race was genuinely concurrent ───────────────────────────
        expect(balancesSeenByRacers).toEqual([STARTING_BALANCE, STARTING_BALANCE]);

        // ── Exactly one winner ─────────────────────────────────────────
        const winners = outcomes.filter((o) => o.status === 'fulfilled');
        const losers = outcomes.filter((o) => o.status === 'rejected');
        expect(winners).toHaveLength(1);
        expect(losers).toHaveLength(1);

        // ── The loser failed for one of the two ACCEPTABLE reasons ──────
        const loser = losers[0] as PromiseRejectedResult;
        const loserCode = postgresErrorCodeOf(loser.reason);
        expect(
          ['P0003', '40001'],
          `the losing withdrawal was rejected for an unacceptable reason: ${String(loser.reason)}`,
        ).toContain(loserCode);

        // ── End state ──────────────────────────────────────────────────
        // The money location never went below zero, and exactly one of the
        // two withdrawals is in the ledger.
        const finalRows = await prisma.$queryRaw<{ balance: string }[]>`
          SELECT COALESCE(SUM(debit) - SUM(credit), 0)::text AS balance
            FROM journal_lines
           WHERE money_account_id = ${moneyAccountId}::uuid`;
        const finalBalance = new Prisma.Decimal(finalRows[0]?.balance ?? 'NaN');
        expect(finalBalance.isNegative()).toBe(false);
        expect(finalBalance.toFixed(2)).toBe(SURVIVING_BALANCE);

        const persistedWithdrawals = await prisma.journalLine.findMany({
          where: { journalEntryId: { in: [...withdrawalEntryIds] } },
          select: { journalEntryId: true },
          distinct: ['journalEntryId'],
        });
        const winnerEntryId = (winners[0] as PromiseFulfilledResult<string>).value;
        expect(persistedWithdrawals.map((l) => l.journalEntryId)).toEqual([winnerEntryId]);

        // …and the loser left nothing behind at all, not even a half-posted
        // line: its whole transaction rolled back.
        const loserEntryId = withdrawalEntryIds.find((id) => id !== winnerEntryId);
        expect(await prisma.journalLine.count({ where: { journalEntryId: loserEntryId } })).toBe(0);
      } finally {
        // ── Cleanup ─────────────────────────────────────────────────────
        // Journal rows are immutable (Trigger 5, BR-02) — a plain DELETE is
        // blocked by the very trigger this suite exists to protect. The
        // sanctioned test-only escape hatch is `SET LOCAL
        // session_replication_role = replica`, which suspends every trigger
        // (the FK ones included, so delete order does not matter) for this
        // transaction ONLY.
        //
        // reference_number_counters needs no repair: this test never let
        // Trigger 6 run, so the counter was never incremented in the first
        // place. That is checked rather than assumed, immediately AFTER this
        // block — never inside it, because an assertion that throws from a
        // `finally` would replace, and so hide, a genuine race failure.
        await prisma.$transaction(async (tx) => {
          await bypassTriggersForTest(tx);
          await tx.journalLine.deleteMany({ where: { journalEntryId: { in: allEntryIds } } });
          await tx.journalEntry.deleteMany({ where: { id: { in: allEntryIds } } });
          await tx.moneyAccount.deleteMany({ where: { id: moneyAccountId } });
        });
      }

      // Cleanup ran, and the ledger is exactly where it was: nothing this
      // test committed survives, and the gap-free reference-number sequence
      // was never advanced.
      const counterAtEnd = await prisma.referenceNumberCounter.findUnique({ where: { year } });
      expect(counterAtEnd?.lastSequence).toBe(counterAtStart?.lastSequence);
      expect(await prisma.journalEntry.count({ where: { id: { in: allEntryIds } } })).toBe(0);
      expect(await prisma.moneyAccount.count({ where: { id: moneyAccountId } })).toBe(0);
    });
  });

  describe('(b) Profit Withdrawal floor — WD-02', () => {
    async function fundProfitShare(
      tx: Prisma.TransactionClient,
      founderId: string,
      amount: string,
    ) {
      const pAndL = await getSeededAccount(tx, '3900');
      const { profitShare: account } = await getFounderEquityAccounts(tx, founderId);
      const entry = await insertJournalEntry(tx, {
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: founderId,
      });
      await insertJournalLine(tx, { journalEntryId: entry.id, accountId: pAndL.id, debit: amount });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: account.id,
        credit: amount,
      });
      return account;
    }

    it('positive: withdrawing exactly the available Profit Share balance succeeds', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '2000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '2000.00',
        });

        const profitShareAccount = await fundProfitShare(tx, maruf.id, '300.00');

        const withdrawal = await insertJournalEntry(tx, {
          entryType: 'PROFIT_WITHDRAWAL',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: withdrawal.id,
          accountId: bank.id,
          credit: '300.00',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: withdrawal.id,
            accountId: profitShareAccount.id,
            debit: '300.00',
          }),
        ).resolves.toBeDefined();
      });
    });

    it('negative: withdrawing more than the available Profit Share balance fails with WD-02', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '2000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '2000.00',
        });

        const profitShareAccount = await fundProfitShare(tx, maruf.id, '300.00');

        const withdrawal = await insertJournalEntry(tx, {
          entryType: 'PROFIT_WITHDRAWAL',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: withdrawal.id,
          accountId: bank.id,
          credit: '300.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: withdrawal.id,
            accountId: profitShareAccount.id,
            debit: '300.01',
          }),
        ).rejects.toThrow(/WD-02/);
      });
    });

    it('boundary: with zero Profit Share balance, any withdrawal fails', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '2000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '2000.00',
        });

        const { profitShare } = await getFounderEquityAccounts(tx, maruf.id);

        const withdrawal = await insertJournalEntry(tx, {
          entryType: 'PROFIT_WITHDRAWAL',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: withdrawal.id,
          accountId: bank.id,
          credit: '0.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: withdrawal.id,
            accountId: profitShare.id,
            debit: '0.01',
          }),
        ).rejects.toThrow(/WD-02/);
      });
    });
  });

  describe('(c) Capital Return capped combined-position formula — BR-25', () => {
    it('positive: return exactly at Capital balance (Profit Share neutral) succeeds', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '1000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '1000.00',
        });

        const ret = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: ret.id,
          accountId: bank.id,
          credit: '1000.00',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: ret.id,
            accountId: capital.id,
            debit: '1000.00',
          }),
        ).resolves.toBeDefined();
      });
    });

    it('negative: return exceeding Capital balance fails with BR-25', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const revenue = await getSeededAccount(tx, '4100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '1000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '1000.00',
        });

        // Give the money location cash headroom beyond the capital being
        // returned, so BR-19 (cash floor) passes cleanly and the return is
        // rejected on the equity cap (BR-25) alone — isolating the check
        // this test targets. Revenue doesn't touch the equity account.
        const topUp = await insertJournalEntry(tx, {
          entryType: 'REVENUE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: topUp.id,
          accountId: bank.id,
          debit: '1.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: topUp.id,
          accountId: revenue.id,
          credit: '1.00',
        });

        const ret = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: ret.id,
          accountId: bank.id,
          credit: '1000.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: ret.id,
            accountId: capital.id,
            debit: '1000.01',
          }),
        ).rejects.toThrow(/BR-25/);
      });
    });

    it('boundary: an absorbed loss (negative Profit Share) reduces the available Capital Return cap', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const pAndL = await getSeededAccount(tx, '3900');
        const money = await createTestMoneyAccount(tx);
        const { profitShare } = await getFounderEquityAccounts(tx, maruf.id);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '1000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '1000.00',
        });

        // Loss Allocation is exempt from any equity floor (trigger's own
        // documented exemption) — this must succeed even though it drives
        // Profit Share negative.
        const loss = await insertJournalEntry(tx, {
          entryType: 'FORMAL_EQUITY_ADJUSTMENT',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: loss.id,
          accountId: profitShare.id,
          debit: '200.00',
        });
        await expect(
          insertJournalLine(tx, { journalEntryId: loss.id, accountId: pAndL.id, credit: '200.00' }),
        ).resolves.toBeDefined();

        // available = GREATEST(0, 1000 + LEAST(0, -200)) = 800
        const retOk = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: retOk.id,
          accountId: bank.id,
          credit: '800.00',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: retOk.id,
            accountId: capital.id,
            debit: '800.00',
          }),
        ).resolves.toBeDefined();

        const retFail = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: retFail.id,
          accountId: bank.id,
          credit: '0.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: retFail.id,
            accountId: capital.id,
            debit: '0.01',
          }),
        ).rejects.toThrow(/BR-25/);
      });
    });
  });
});
