import { Prisma, type PrismaClient } from '@prisma/client';

/**
 * The single place every Unit of Work opens its write transaction.
 *
 * SERIALIZABLE isolation, exactly as before (Development Specification
 * §2.2) — plus one extra statement that is not cosmetic, explained below.
 *
 * ── Why `SET CONSTRAINTS ALL IMMEDIATE` is here ─────────────────────────
 *
 * Two of this system's integrity triggers are DEFERRABLE INITIALLY
 * DEFERRED constraint triggers, and are deferred for good reason:
 *
 *   Trigger 1 (BR-01, journal balance)  — an entry is only balanced once
 *     ALL of its lines are inserted, so the check cannot run per row.
 *   Trigger 4 (BR-26, atomic reversal)  — a reversal and its linked
 *     allocation reversal must both land before the pair can be judged.
 *
 * A deferred constraint trigger fires at COMMIT. That is the problem.
 *
 * Verified empirically against PostgreSQL 16 with Prisma 5.22 on
 * 2026-08-17 (Roadmap item 0.2 — the verification this codebase had
 * flagged as never performed):
 *
 *   Given an interactive `$transaction` whose callback writes an
 *   UNBALANCED entry and returns normally, PostgreSQL correctly rejects
 *   the COMMIT and rolls the transaction back — but Prisma logs
 *   `transaction failed to commit` at error level and DOES NOT THROW.
 *   `$transaction` resolves with the callback's return value.
 *
 *   The caller is therefore told the write SUCCEEDED while nothing was
 *   written. For a financial system that is the worst available outcome:
 *   not a rejection, not a crash, but a false confirmation.
 *
 * Running `SET CONSTRAINTS ALL IMMEDIATE` as the last statement inside the
 * transaction forces every still-deferred constraint to be evaluated THERE,
 * where a violation surfaces as an ordinary query error that Prisma does
 * throw (a `PrismaClientKnownRequestError` carrying the trigger's own
 * ERRCODE in `.meta.code` — which is what makes the error-code mapping in
 * errors/LedgerErrors.ts possible at all, see TR-DB-01).
 *
 * The deferral is preserved where it matters and removed where it hurts:
 * the triggers still do not fire per row — every line of the entry is
 * already inserted by the time this runs — they simply fire a moment
 * before COMMIT instead of during it.
 *
 * This is deliberately NOT left to each Unit of Work to remember. There are
 * nine of them; a new one that forgot this line would silently lose the
 * only enforcement of BR-01 and BR-26 for its own write path, and the
 * failure mode is a success message, so no test that only checks the happy
 * path would catch it.
 *
 * Regression-checked at the same time: a well-formed balanced entry still
 * commits normally through this path, and Trigger 6 still assigns its
 * reference number.
 */
export async function runSerializableWrite<TContext, TResult>(
  db: PrismaClient,
  buildContext: (tx: Prisma.TransactionClient) => TContext,
  fn: (ctx: TContext) => Promise<TResult>,
): Promise<TResult> {
  return db.$transaction(
    async (tx) => {
      const result = await fn(buildContext(tx));

      // Must run only after `fn` has resolved — a deferred check evaluated
      // mid-write would defeat the purpose of deferring it. If `fn` throws,
      // neither statement runs and the transaction rolls back on the
      // original error, which is correct.
      //
      // The DEFERRED restore is not redundant. `SET CONSTRAINTS` is
      // TRANSACTION-scoped, not statement-scoped: leaving the mode IMMEDIATE
      // would make every subsequent write in the same transaction check its
      // deferred triggers per row. That breaks any caller that composes more
      // than one write whose intermediate state is legitimately invalid —
      // most importantly `reverse()`, which inserts a reversal and its linked
      // allocation reversal as two separate statements and depends on
      // Trigger 4 (BR-26) only judging the pair once both exist. Restoring
      // DEFERRED returns the transaction to the state it started in, so this
      // helper composes safely whether it owns the transaction or is nested
      // inside one.
      //
      // `ALL DEFERRED` only affects constraints declared DEFERRABLE, and the
      // only two here (Triggers 1 and 4) are DEFERRABLE INITIALLY DEFERRED —
      // so this restores their original mode exactly rather than changing
      // anything else.
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL DEFERRED');

      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
