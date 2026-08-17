import { describe, expect, it } from 'vitest';
import type { Account, AccountRole } from '@prisma/client';
import {
  ConflictError,
  IntegrityRuleViolationError,
  NotFoundError,
  ValidationError,
} from '../../../src/errors/AppError.js';
import { generateId } from '../../../src/lib/id.js';
import { PrismaCloseUnitOfWork } from '../../../src/repositories/close-unit-of-work/close-unit-of-work.js';
import type {
  CloseUnitOfWork,
  CloseWriteContext,
} from '../../../src/repositories/close-unit-of-work/types.js';
import type {
  AccountResolver,
  RoleCoverageReport,
} from '../../../src/services/account-resolver/types.js';
import { isLiveDatabaseAvailable, withRollback } from '../../helpers/db-test.js';
import { makeCloseService, recordingEvents } from './close-fixture.js';
import { IN_SEPTEMBER, post, seedSeptemberLedger, settleReviewSteps } from './september-ledger.js';

/**
 * Close Service against a live database: the state machine, the checklist
 * and its named blockers (FR-140), and — the one that matters most — that a
 * failed post-close verification really does roll the closing entries back
 * (TR-CLO-01) rather than merely reporting that it would have.
 *
 * The four closing entries' arithmetic is proved separately and directly in
 * closing-entries.pure.test.ts; the end-to-end figures are proved in
 * test/scenarios/s15-period-close.test.ts. This file is about everything
 * around them.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * A unit of work that hands the close a MIS-WIRED chart: RETAINED_EARNINGS
 * resolves to the Income Summary account.
 *
 * Chosen deliberately over an easier fault. Every entry the close then
 * posts is still perfectly balanced, touches only accounts it is allowed
 * to touch, and lands inside an open CLOSING period — so Trigger 1,
 * Trigger 2, Trigger 3 and Trigger 10 all accept it without complaint. The
 * ONLY thing that can catch it is post-close verification, which is exactly
 * the class of failure TR-CLO-01 exists for.
 */
class MisresolvingCloseUnitOfWork implements CloseUnitOfWork {
  constructor(private readonly inner: CloseUnitOfWork) {}

  async runSerializable<T>(fn: (ctx: CloseWriteContext) => Promise<T>): Promise<T> {
    return this.inner.runSerializable((ctx) => {
      const real = ctx.accountResolver;
      const swapped: AccountResolver = {
        resolve: (role: AccountRole): Promise<Account> =>
          real.resolve(role === 'RETAINED_EARNINGS' ? 'INCOME_SUMMARY' : role),
        // Passed straight through: this wrapper's whole purpose is to
        // misresolve ONE role on `resolve`, and softening a different method
        // would change what the test proves.
        tryResolve: (role: AccountRole): Promise<Account | null> => real.tryResolve(role),
        resolveForOwner: (role: AccountRole, founderId: string): Promise<Account> =>
          real.resolveForOwner(role, founderId),
        resolveMany: (roles: AccountRole[]): Promise<Map<AccountRole, Account>> =>
          real.resolveMany(roles),
        verifyRolesBound: (roles: AccountRole[]): Promise<RoleCoverageReport> =>
          real.verifyRolesBound(roles),
      };
      return fn({ ...ctx, accountResolver: swapped });
    });
  }
}

describe.runIf(dbAvailable)('CloseService — discovering a period', () => {
  it('lists periods NEWEST FIRST, which is the order a period picker needs', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      // seedSeptemberLedger creates a September period nested inside the
      // seeded statutory year, so there are at least two rows to order.
      const seeded = await seedSeptemberLedger(tx);

      const periods = await close.listPeriods();

      expect(periods.length).toBeGreaterThanOrEqual(2);
      expect(periods[0]!.id).toBe(seeded.period.id);
      // Asserted as a property over the WHOLE list, not just its head: a
      // list that happens to begin with the newest row but is otherwise
      // unordered passes a first-element check and still shows a founder
      // their fiscal history shuffled.
      for (let i = 1; i < periods.length; i += 1) {
        expect(periods[i - 1]!.periodStart.getTime()).toBeGreaterThanOrEqual(
          periods[i]!.periodStart.getTime(),
        );
      }
    });
  });

  it("does not mutate the repository's own array while reversing it", async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      await seedSeptemberLedger(tx);

      // Two calls must agree. `Array.prototype.reverse` mutates in place,
      // so reversing the array a repository handed back — one it may cache
      // or reuse — gives the opposite order on the second call. That is a
      // bug which only appears on the second request and is miserable to
      // trace back from a UI.
      const first = await close.listPeriods();
      const second = await close.listPeriods();
      expect(second.map((p) => p.id)).toEqual(first.map((p) => p.id));
    });
  });

  it('returns the MOST SPECIFIC period containing today, resolving the overlap the way Trigger 10 does', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const today = new Date();
      const day = 24 * 60 * 60 * 1000;
      const nested = await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: new Date(today.getTime() - day),
          periodEnd: new Date(today.getTime() + day),
          status: 'OPEN',
        },
      });

      const current = await close.currentPeriod();

      // Periods overlap in the real chart — a month nested inside the
      // seeded statutory year — so "the period containing today" has more
      // than one answer and the tie-break matters. Trigger 10 is the
      // authority on which period a posting falls in; if this returned the
      // enclosing year instead, the service would be telling the founder
      // something the database disagrees with.
      expect(current?.id).toBe(nested.id);
    });
  });

  it('returns null — not an error — when no period covers today', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      // A business between fiscal years genuinely has no current period.
      // A picker asking for a sensible default should be told "there is
      // not one", not made to catch an exception for an ordinary state.
      await tx.journalLine.deleteMany({});
      await tx.journalEntry.deleteMany({});
      await tx.fiscalPeriod.deleteMany({});

      await expect(close.currentPeriod()).resolves.toBeNull();
    });
  });
});

describe.runIf(dbAvailable)('CloseService — starting a close', () => {
  it('moves the period to CLOSING and seeds the checklist in dependency order', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);

      const started = await close.startClose(period.id, marufId);

      expect(started.fiscalPeriod.status).toBe('CLOSING');
      expect(started.closeRun.status).toBe('IN_PROGRESS');
      expect(started.checklist.map((i) => i.sequence)).toEqual([0, 1, 2, 3, 4]);
      // Dependency order is explicit, not implied by position alone.
      expect(started.checklist[2]?.dependsOn).toEqual([
        'RECONCILE_MONEY_LOCATIONS',
        'REVIEW_ADJUSTED_TRIAL_BALANCE',
      ]);
    });
  });

  it('ships ONLY steps whose engines exist — no depreciation, amortization or inventory item', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      const { checklist } = await close.startClose(period.id, marufId);

      // FR-140's full sequence also names adjusting entries. Those engines
      // do not exist in this build, and a step the user believes ran when
      // nothing ran is worse than an absent one.
      const keys = checklist.map((i) => i.itemKey).join(' ');
      expect(keys).not.toMatch(/DEPRECIATION|AMORTIZATION|INVENTORY|POST_ADJUST/i);
      expect(checklist).toHaveLength(5);
    });
  });

  it('refuses a second close while one is in progress', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await expect(close.startClose(period.id, marufId)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it('refuses to start on a period that is not OPEN', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      await tx.fiscalPeriod.update({ where: { id: period.id }, data: { status: 'LOCKED' } });
      const close = makeCloseService(tx);
      await expect(close.startClose(period.id, marufId)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it('reports an unknown period as not found', async () => {
    await withRollback(async (tx) => {
      const { marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await expect(
        close.startClose('00000000-0000-0000-0000-000000000000', marufId),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe.runIf(dbAvailable)('CloseService — the checklist and its blockers (FR-140)', () => {
  it('NAMES the unreconciled money locations rather than reporting a bare "blocked"', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);

      const [reconcile] = await close.getChecklist(period.id);
      expect(reconcile?.status).toBe('BLOCKED');
      expect(reconcile?.blockerReason).toContain('S-15 Bank');
      expect(reconcile?.blockerReason).toContain('no completed reconciliation');
    });
  });

  it('blocks a later step on the step it is waiting for, naming that step', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);

      const checklist = await close.getChecklist(period.id);
      const trialBalance = checklist.find((i) => i.itemKey === 'REVIEW_ADJUSTED_TRIAL_BALANCE');
      expect(trialBalance?.status).toBe('BLOCKED');
      expect(trialBalance?.blockerReason).toContain('Reconcile every money location');
    });
  });

  it('clears the dependency blocker once the earlier step is skipped with a reason', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);

      const checklist = await close.skipChecklistItem(
        period.id,
        'RECONCILE_MONEY_LOCATIONS',
        marufId,
        'No statement for this scenario',
      );
      expect(checklist[0]?.status).toBe('SKIPPED');
      expect(checklist[0]?.skipReason).toBe('No statement for this scenario');
      expect(checklist[1]?.status).toBe('PENDING');
      expect(checklist[1]?.blockerReason).toBeNull();
    });
  });

  it('refuses to complete a blocked step, and persists the reason on the row', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      const { closeRun } = await close.startClose(period.id, marufId);

      await expect(
        close.completeChecklistItem(period.id, 'REVIEW_STATEMENTS', marufId),
      ).rejects.toBeInstanceOf(ConflictError);

      // Persisted, so the stored close explains itself to whoever reads it
      // later, not only to whoever saw the HTTP error.
      const row = await tx.closeChecklistItem.findFirstOrThrow({
        where: { closeRunId: closeRun.id, itemKey: 'REVIEW_STATEMENTS' },
      });
      expect(row.status).toBe('BLOCKED');
      expect(row.blockerReason).toContain('Reconcile every money location');
    });
  });

  it('refuses to hand-complete the two steps the engine owns', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);

      for (const key of ['POST_CLOSING_ENTRIES', 'LOCK_PERIOD']) {
        await expect(close.completeChecklistItem(period.id, key, marufId)).rejects.toBeInstanceOf(
          ValidationError,
        );
        await expect(
          close.skipChecklistItem(period.id, key, marufId, 'because'),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      const checklist = await close.getChecklist(period.id);
      expect(checklist.filter((i) => !i.userCompletable).map((i) => i.itemKey)).toEqual([
        'POST_CLOSING_ENTRIES',
        'LOCK_PERIOD',
      ]);
    });
  });

  it('requires a reason to skip a step', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await expect(
        close.skipChecklistItem(period.id, 'RECONCILE_MONEY_LOCATIONS', marufId, '   '),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it('has no checklist to show before a close has been started', async () => {
    await withRollback(async (tx) => {
      const { period } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await expect(close.getChecklist(period.id)).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe.runIf(dbAvailable)('CloseService — posting the closing entries', () => {
  it('refuses while the period is still OPEN', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await expect(close.postClosingEntries(period.id, marufId)).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  it('refuses a second run — the period is CLOSED by the first', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      await close.postClosingEntries(period.id, marufId);
      await expect(close.postClosingEntries(period.id, marufId)).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  it('marks POST_CLOSING_ENTRIES complete and stores the verification result on the run', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      const result = await close.postClosingEntries(period.id, marufId);

      const checklist = await close.getChecklist(period.id);
      expect(checklist.find((i) => i.itemKey === 'POST_CLOSING_ENTRIES')?.status).toBe('COMPLETE');

      const stored = await tx.closePeriodRun.findUniqueOrThrow({
        where: { id: result.closeRun.id },
      });
      // Stored so a completed close can be SHOWN to have been checked
      // rather than merely asserted.
      expect(stored.verificationResult).toMatchObject({
        passed: true,
        netIncome: '150000.00',
        distributions: '40000.00',
        retainedEarningsChange: '110000.00',
      });
    });
  });
});

describe.runIf(dbAvailable)(
  'CloseService — post-close verification blocks and rolls back (TR-CLO-01)',
  () => {
    it('rolls the closing entries back and leaves the period CLOSING when verification fails', async () => {
      await withRollback(async (tx) => {
        const { period, marufId } = await seedSeptemberLedger(tx);
        const events = recordingEvents();

        const close = makeCloseService(tx, events, {
          savepoints: true,
          unitOfWork: (client) =>
            new MisresolvingCloseUnitOfWork(new PrismaCloseUnitOfWork(client)),
        });

        await close.startClose(period.id, marufId);
        await settleReviewSteps(close, period.id, marufId);

        const error = await close.postClosingEntries(period.id, marufId).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(IntegrityRuleViolationError);
        const message = (error as Error).message;
        expect(message).toContain('rolled back');

        // THE POINT OF THIS TEST. Income Summary's zero balance is asserted
        // SEPARATELY from INV-15, and that separation is the only thing that
        // catches this fault:
        //   - INV-15 passes. Every revenue, expense and drawings account IS
        //     zero — the close swept all of them correctly.
        //   - INV-09 passes TOO, and deceptively so: the mis-wiring points
        //     the verification at the same wrong account the posting used, so
        //     the identity checks out against itself. This is exactly how a
        //     close "looks successful and is wrong".
        //   - Only the explicit Income Summary assertion sees the 110,000.00
        //     the clearing account is still holding.
        // Fold check (2) into check (1) and this close would have been
        // accepted and locked.
        expect(message).toContain('clearing account did not clear');
        expect(message).toContain('110000.00');

        // The rollback is real, not merely promised.
        expect(await tx.journalEntry.count({ where: { isClosing: true } })).toBe(0);
        const after = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id: period.id } });
        expect(after.status).toBe('CLOSING');
        expect(after.lockedAt).toBeNull();

        // And the lock is blocked, because the checklist step the engine owns
        // never completed.
        await expect(close.lockPeriod(period.id, marufId)).rejects.toBeInstanceOf(ConflictError);

        // No `close.entriesPosted` was ever published — the event only exists
        // after the transaction resolves.
        expect(events.events.map((e) => e.eventType)).toEqual(['close.started']);
      });
    });

    it('fails INV-09 exactly when retained earnings moved by anything other than net income less distributions', async () => {
      await withRollback(async (tx) => {
        const { period, marufId } = await seedSeptemberLedger(tx);

        // A direct 5,000.00 credit to Retained Earnings inside the period
        // being closed, posted while the period is still OPEN so it goes in
        // through an ordinary path. September's net income (150,000.00) and
        // distributions (40,000.00) are unchanged, so INV-09 demands a
        // movement of 110,000.00 — and retained earnings will move 115,000.00.
        await post(tx, {
          entryType: 'OPENING_BALANCE',
          entryDate: IN_SEPTEMBER,
          founderId: marufId,
          reason: 'A direct posting to retained earnings',
          lines: [
            { code: '3300', credit: '5000.00' },
            { code: '3800', debit: '5000.00' },
          ],
        });

        const close = makeCloseService(tx, recordingEvents(), { savepoints: true });
        await close.startClose(period.id, marufId);
        await settleReviewSteps(close, period.id, marufId);

        const error = await close.postClosingEntries(period.id, marufId).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(IntegrityRuleViolationError);
        const message = (error as Error).message;
        expect(message).toContain('Retained earnings moved by 115000.00');
        expect(message).toContain('is 110000.00');
        // Exact, not tolerant: off by the 5,000.00 that does not belong.
        expect(message).toContain('off by 5000.00');

        expect(await tx.journalEntry.count({ where: { isClosing: true } })).toBe(0);
        const after = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id: period.id } });
        expect(after.status).toBe('CLOSING');
      });
    });
  },
);

describe.runIf(dbAvailable)('CloseService — lock and reopen', () => {
  it('refuses to lock while any checklist step is outstanding, listing them', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);

      const error = await close.lockPeriod(period.id, marufId).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toContain('Reconcile every money location');
    });
  });

  it('refuses to lock a period whose closing entries have not been posted', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);

      // Every USER step is settled, but POST_CLOSING_ENTRIES is engine-owned
      // and still pending — so the lock is refused on the checklist, before
      // it can even reach the period-status check.
      await expect(close.lockPeriod(period.id, marufId)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it('requires a reason to reopen (FR-144)', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      await close.postClosingEntries(period.id, marufId);
      await close.lockPeriod(period.id, marufId);

      await expect(close.reopenPeriod(period.id, marufId, '  ')).rejects.toBeInstanceOf(
        ValidationError,
      );
    });
  });

  it('refuses to reopen a period that was never closed', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await expect(close.reopenPeriod(period.id, marufId, 'because')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  it('reopens a CLOSED period that was never locked, and can then be closed again', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);
      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      await close.postClosingEntries(period.id, marufId);

      const reopened = await close.reopenPeriod(period.id, marufId, 'Adjustment needed');
      expect(reopened.fiscalPeriod.status).toBe('OPEN');

      // A second close run, from scratch, reaching the same figures — the
      // reversals carry isClosing, so they are excluded from the period's
      // net income exactly as the originals are.
      const second = await close.startClose(period.id, marufId);
      expect(second.closeRun.id).not.toBe(reopened.closeRun.id);
      await settleReviewSteps(close, period.id, marufId);
      const result = await close.postClosingEntries(period.id, marufId);
      expect(result.plan.netIncome.toFixed(2)).toBe('150000.00');
      expect(result.plan.totalDistributions.toFixed(2)).toBe('40000.00');
      expect(result.verification.passed).toBe(true);

      expect((await close.listCloseRuns(period.id)).map((r) => r.status)).toEqual([
        'IN_PROGRESS',
        'ABANDONED',
      ]);
    });
  });

  it('publishes a reopen event carrying the actor and the reason (TR-CLO-02)', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const events = recordingEvents();
      const close = makeCloseService(tx, events);
      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      await close.postClosingEntries(period.id, marufId);
      await close.lockPeriod(period.id, marufId);
      await close.reopenPeriod(period.id, marufId, 'A late supplier invoice arrived');

      const reopened = events.events.find((e) => e.eventType === 'close.periodReopened');
      expect(reopened?.payload).toMatchObject({
        fiscalPeriodId: period.id,
        reopenedByFounderId: marufId,
        reason: 'A late supplier invoice arrived',
      });
    });
  });
});
