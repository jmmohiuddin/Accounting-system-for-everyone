import { Prisma, type Account, type ClosePeriodRun, type FiscalPeriod } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import {
  ConflictError,
  IntegrityRuleViolationError,
  NotFoundError,
  ValidationError,
} from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { closeChecklistRepository } from '../../repositories/close-checklist-repository/close-checklist.repository.js';
import type { CloseChecklistRepository } from '../../repositories/close-checklist-repository/types.js';
import { closeRunRepository } from '../../repositories/close-run-repository/close-run.repository.js';
import type { CloseRunRepository } from '../../repositories/close-run-repository/types.js';
import { closeUnitOfWork } from '../../repositories/close-unit-of-work/close-unit-of-work.js';
import type {
  CloseUnitOfWork,
  CloseWriteContext,
} from '../../repositories/close-unit-of-work/types.js';
import { fiscalPeriodRepository } from '../../repositories/fiscal-period-repository/fiscal-period.repository.js';
import type { FiscalPeriodRepository } from '../../repositories/fiscal-period-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { statementImportRepository } from '../../repositories/statement-import-repository/statement-import.repository.js';
import type { StatementImportRepository } from '../../repositories/statement-import-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type {
  JournalEntryWithLines,
  JournalLineInput,
  JournalPostingService,
} from '../journal-posting/types.js';
import {
  buildCloseDistributionLines,
  buildCloseExpenseLines,
  buildCloseIncomeSummaryLines,
  buildCloseRevenueLines,
  buildClosingPlan,
  distributionOf,
} from './closing-entries.js';
import { buildPeriodGrid, fiscalYearBounds } from './fiscal-year.js';
import {
  CLOSE_CHECKLIST_STEPS,
  ENGINE_OWNED_CHECKLIST_ITEMS,
  type ChecklistItemView,
  type CloseRunWithChecklist,
  type CloseService,
  type CloseVerificationCheck,
  type CloseVerificationResult,
  type ClosingEntriesResult,
  type ClosingPlan,
  type OpenFiscalYearInput,
  type OwnerDrawingsMovement,
  type PriorPeriodAdjustmentInput,
  type PriorPeriodAdjustmentResult,
  type ReopenPeriodResult,
  type TemporaryAccountMovement,
  type YearEndCarryForward,
  type YearEndRollforwardResult,
} from './types.js';

/** Provenance keys (FR-46). The close run's id is the shared `sourceId`
 * that makes the four closing entries one linked set (TR-TXN-04), which is
 * how `reopenPeriod` finds them again. */
const CLOSE_SOURCE_TYPE = 'close-run';
const CLOSE_REVERSAL_SOURCE_TYPE = 'close-run-reopen';

/**
 * FR-145's cross-reference. The `sourceId` is the FISCAL PERIOD the
 * correction relates to, not a journal entry — a prior-period adjustment
 * corrects a period's reported result, and the misstatement it puts right is
 * very often the ABSENCE of an entry rather than a wrong one, which no
 * entry id could point at.
 */
const PRIOR_PERIOD_ADJUSTMENT_SOURCE_TYPE = 'prior-period-adjustment';

/**
 * Closing entries are posted as `FORMAL_EQUITY_ADJUSTMENT`.
 *
 * This is a genuine constraint, not a preference. `JournalEntryType` has no
 * CLOSING member and the schema is frozen for this slice, while Trigger 2
 * (BR-24, the Equity Change Rule) rejects any line touching an EQUITY
 * account unless its entry is one of eight permitted types. Steps 3 and 4
 * touch Retained Earnings and the per-founder drawings accounts, so they
 * MUST be one of those eight.
 *
 * FORMAL_EQUITY_ADJUSTMENT is the only one of the eight that means "a
 * deliberate, reasoned movement of equity" without already meaning
 * something else. PROFIT_ALLOCATION/LOSS_ALLOCATION were rejected: in this
 * codebase they name the 50/50 founder sweep (Architecture §7.3), which
 * carries its own BR-26 linked-reversal semantics through `sourceEntryId`
 * — reusing the type would make an entry's meaning ambiguous to Trigger 4
 * and to every report that reads entry types.
 *
 * The actual discriminator for a closing entry is `isClosing`, which is a
 * column the schema DOES have and which Trigger 10 already reads. All four
 * steps use the same type so the set reads uniformly in the journal.
 */
const CLOSING_ENTRY_TYPE = 'FORMAL_EQUITY_ADJUSTMENT' as const;

/**
 * The Period Close engine (PRD M15, TR §5.7, FR-140 to FR-147).
 *
 * Owns three things and deliberately no more:
 *  - the FiscalPeriod status machine (OPEN → CLOSING → CLOSED → LOCKED, and
 *    back to OPEN on a reopen);
 *  - the four closing entries, posted through Journal Posting Service like
 *    every other engine (A1) and resolved entirely by semantic role (R-11,
 *    TR-COA-01) — this file contains no account code;
 *  - post-close verification (TR-CLO-01), which runs INSIDE the posting
 *    transaction so a failure rolls the closing entries back rather than
 *    leaving a half-closed period behind.
 *
 * What it does NOT own: the period lock itself. Trigger 10 is the authority
 * (TR-PER-01 — "imports, scheduled jobs and future code paths must all be
 * covered"); the status checks in this file are defence in depth (A3) that
 * fail fast with a readable message, never the enforcement.
 */
export class CloseServiceImpl implements CloseService {
  constructor(
    private readonly unitOfWork: CloseUnitOfWork = closeUnitOfWork,
    private readonly periods: FiscalPeriodRepository = fiscalPeriodRepository,
    private readonly closeRuns: CloseRunRepository = closeRunRepository,
    private readonly checklistItems: CloseChecklistRepository = closeChecklistRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly statementImports: StatementImportRepository = statementImportRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly events: EventPublisher = eventBus,
  ) {}

  // ── Discovering a period (the entry point to every method below) ───────

  /**
   * Every fiscal period, newest first. See the interface for why the order
   * is decided here and not in the client.
   *
   * `slice()` before `reverse()`, deliberately: `Array.prototype.reverse`
   * mutates in place, and the array a repository hands back is not this
   * method's to modify.
   */
  async listPeriods(): Promise<FiscalPeriod[]> {
    return (await this.periods.findAll()).slice().reverse();
  }

  /** The period containing today, or null if none does. */
  async currentPeriod(): Promise<FiscalPeriod | null> {
    return this.periods.findContaining(new Date());
  }

  // ── Starting a close ───────────────────────────────────────────────────

  async startClose(
    fiscalPeriodId: string,
    startedByFounderId: string,
  ): Promise<CloseRunWithChecklist> {
    const { closeRun, fiscalPeriod } = await this.unitOfWork.runSerializable(async (ctx) => {
      const period = await this.requirePeriod(ctx, fiscalPeriodId);
      if (period.status !== 'OPEN') {
        throw new ConflictError(
          `Fiscal period ${formatPeriod(period)} is ${period.status}, not OPEN — a close can ` +
            'only be started on an open period. Reopen it first if it needs to be closed again.',
        );
      }
      if (await ctx.closeRunRepository.findInProgressForPeriod(fiscalPeriodId)) {
        throw new ConflictError(
          `A close is already in progress for fiscal period ${formatPeriod(period)}.`,
        );
      }

      const run = await ctx.closeRunRepository.create({
        id: generateId(),
        fiscalPeriodId,
        startedByFounderId,
      });
      await ctx.closeChecklistRepository.createMany(
        CLOSE_CHECKLIST_STEPS.map((step, index) => ({
          id: generateId(),
          closeRunId: run.id,
          itemKey: step.itemKey,
          label: step.label,
          // The array index IS the dependency order (FR-140) — see the
          // CLOSE_CHECKLIST_STEPS comment.
          sequence: index,
        })),
      );

      // From here on Trigger 10 admits only adjusting and closing entries
      // into this period. Ordinary business postings are already shut out
      // even though nothing has been closed yet — that is the point of the
      // transient state (TR-PER-02).
      const updated = await ctx.fiscalPeriodRepository.updateStatus(fiscalPeriodId, {
        status: 'CLOSING',
      });
      return { closeRun: run, fiscalPeriod: updated };
    });

    this.publish(() =>
      createEvent('close.started', {
        closeRunId: closeRun.id,
        fiscalPeriodId,
        startedByFounderId,
      }),
    );

    return { closeRun, fiscalPeriod, checklist: await this.getChecklist(fiscalPeriodId) };
  }

  // ── The checklist (FR-140) ─────────────────────────────────────────────

  async getChecklist(fiscalPeriodId: string): Promise<ChecklistItemView[]> {
    const period = await this.periods.findById(fiscalPeriodId);
    if (!period) throw new NotFoundError(`Fiscal period ${fiscalPeriodId} does not exist`);

    const run = await this.currentRun(fiscalPeriodId);
    const stored = await this.checklistItems.findByCloseRun(run.id);
    const blockers = await this.computeStepBlockers(period);

    // Blockers are computed on every read and never persisted. A blocker
    // clears through an action taken somewhere else entirely — finishing a
    // reconciliation, posting a correcting entry — that this engine never
    // observes, so a stored blocker would go stale the moment it mattered.
    // What IS persisted is the durable half: COMPLETE and SKIPPED, both of
    // them decisions somebody made.
    const views: ChecklistItemView[] = [];
    for (const [index, item] of stored.entries()) {
      const settled = item.status === 'COMPLETE' || item.status === 'SKIPPED';
      const pendingPredecessor = views.find(
        (v, i) => i < index && v.status !== 'COMPLETE' && v.status !== 'SKIPPED',
      );

      const blocker = settled
        ? null
        : pendingPredecessor
          ? `Waiting on step ${pendingPredecessor.sequence + 1}: ${pendingPredecessor.label}.`
          : (blockers.get(item.itemKey) ?? null);

      views.push({
        itemKey: item.itemKey,
        label: item.label,
        sequence: item.sequence,
        status: settled ? item.status : blocker ? 'BLOCKED' : 'PENDING',
        blockerReason: blocker,
        skipReason: item.skipReason,
        completedAt: item.completedAt,
        dependsOn: stored.slice(0, index).map((prior) => prior.itemKey),
        userCompletable: !isEngineOwned(item.itemKey),
      });
    }
    return views;
  }

  async completeChecklistItem(
    fiscalPeriodId: string,
    itemKey: string,
    _founderId: string,
  ): Promise<ChecklistItemView[]> {
    if (isEngineOwned(itemKey)) {
      throw new ValidationError(
        `"${itemKey}" ticks itself off when the work it describes actually happens. Ticking it ` +
          'by hand would let the month be locked while the checklist claims work your books ' +
          'never received.',
      );
    }

    const run = await this.currentRun(fiscalPeriodId);
    const item = await this.checklistItems.findByKey(run.id, itemKey);
    if (!item) throw new NotFoundError(`Checklist item "${itemKey}" does not exist on this close`);

    const view = (await this.getChecklist(fiscalPeriodId)).find((v) => v.itemKey === itemKey);
    if (view?.blockerReason) {
      // Persist the refusal before throwing, so the stored row explains
      // itself to anyone reading the close afterwards rather than only to
      // whoever saw the HTTP error.
      await this.checklistItems.update(item.id, {
        status: 'BLOCKED',
        blockerReason: view.blockerReason,
      });
      throw new ConflictError(`Cannot complete "${itemKey}": ${view.blockerReason}`);
    }

    await this.checklistItems.update(item.id, {
      status: 'COMPLETE',
      blockerReason: null,
      completedAt: new Date(),
    });
    return this.getChecklist(fiscalPeriodId);
  }

  async skipChecklistItem(
    fiscalPeriodId: string,
    itemKey: string,
    _founderId: string,
    reason: string,
  ): Promise<ChecklistItemView[]> {
    if (!reason.trim()) {
      throw new ValidationError('Skipping a close step requires a reason');
    }
    if (isEngineOwned(itemKey)) {
      throw new ValidationError(
        `"${itemKey}" cannot be skipped — it is the close itself, not a review step.`,
      );
    }

    const run = await this.currentRun(fiscalPeriodId);
    const item = await this.checklistItems.findByKey(run.id, itemKey);
    if (!item) throw new NotFoundError(`Checklist item "${itemKey}" does not exist on this close`);

    await this.checklistItems.update(item.id, {
      status: 'SKIPPED',
      skipReason: reason,
      blockerReason: null,
      completedAt: new Date(),
    });
    return this.getChecklist(fiscalPeriodId);
  }

  // ── The four closing entries (FR-142) ──────────────────────────────────

  async postClosingEntries(
    fiscalPeriodId: string,
    founderId: string,
  ): Promise<ClosingEntriesResult> {
    const result = await this.unitOfWork.runSerializable(async (ctx) => {
      const period = await this.requirePeriod(ctx, fiscalPeriodId);
      if (period.status !== 'CLOSING') {
        throw new ConflictError(
          `Closing ${formatPeriod(period)} has not been started yet — the month is ` +
            `${period.status}. Start closing the month first, then finish it.`,
        );
      }
      const run = await ctx.closeRunRepository.findInProgressForPeriod(fiscalPeriodId);
      if (!run) {
        throw new ConflictError(
          `Fiscal period ${formatPeriod(period)} is CLOSING but has no close run in progress.`,
        );
      }

      const incomeSummary = await ctx.accountResolver.resolve('INCOME_SUMMARY');
      const retainedEarnings = await ctx.accountResolver.resolve('RETAINED_EARNINGS');
      const plan = await this.readClosingPlan(ctx, period);

      // All four entries share one date (the period end, so every one of
      // them falls inside the period being closed), one type, one
      // provenance key, and `isClosing: true` — without which Trigger 10
      // would reject the very first insert.
      const entries: JournalEntryWithLines[] = [];
      const postStep = async (reason: string, lines: JournalLineInput[]): Promise<void> => {
        if (lines.length === 0) return;
        entries.push(
          await this.journalPosting.postWithinTransaction(ctx, {
            entryType: CLOSING_ENTRY_TYPE,
            entryDate: period.periodEnd,
            createdByFounderId: founderId,
            reason,
            isClosing: true,
            sourceType: CLOSE_SOURCE_TYPE,
            sourceId: run.id,
            lines,
          }),
        );
      };

      await postStep(
        'Closing entry 1 of 4 — close revenue: debit each revenue account at its balance, ' +
          'credit Income Summary (FR-142)',
        buildCloseRevenueLines(plan.revenues, incomeSummary.id),
      );
      await postStep(
        'Closing entry 2 of 4 — close expenses: debit Income Summary, credit each expense ' +
          'account at its balance (FR-142)',
        buildCloseExpenseLines(plan.expenses, incomeSummary.id),
      );
      await postStep(
        plan.netIncome.isNegative()
          ? 'Closing entry 3 of 4 — close the loss: debit Retained Earnings, credit Income ' +
              'Summary (FR-142)'
          : 'Closing entry 3 of 4 — close the profit: debit Income Summary, credit Retained ' +
              'Earnings (FR-142)',
        buildCloseIncomeSummaryLines(plan.netIncome, incomeSummary.id, retainedEarnings.id),
      );
      await postStep(
        'Closing entry 4 of 4 — close distributions: debit Retained Earnings, credit each ' +
          "owner's Drawings account at its balance (FR-142)",
        buildCloseDistributionLines(plan.drawings, retainedEarnings.id),
      );

      // TR-CLO-01. Runs here, inside the same transaction as the postings
      // it judges, and throws on failure — which is the whole mechanism by
      // which "any failure blocks the lock and rolls back the closing
      // entries" is true rather than merely intended.
      const verification = await this.verifyClose(ctx, period, incomeSummary, retainedEarnings);
      if (!verification.passed) {
        throw new IntegrityRuleViolationError(
          `The checks we run at the end of ${formatPeriod(period)} did not pass, so everything ` +
            'has been rolled back and the month is still open. Nothing was saved. What did ' +
            'not add up: ' +
            verification.checks
              .filter((c) => !c.passed)
              .map((c) => c.message)
              .join(' '),
          { verification, rule: 'TR-CLO-01' },
        );
      }

      const closeRun = await ctx.closeRunRepository.update(run.id, {
        verificationResult: verification as unknown as Prisma.InputJsonValue,
      });
      const postingItem = await ctx.closeChecklistRepository.findByKey(
        run.id,
        'POST_CLOSING_ENTRIES',
      );
      if (postingItem) {
        await ctx.closeChecklistRepository.update(postingItem.id, {
          status: 'COMPLETE',
          blockerReason: null,
          completedAt: new Date(),
        });
      }

      // CLOSED, not LOCKED: the closing entries are in and verified, but the
      // period is not yet permanently sealed. Trigger 10 already rejects
      // every posting into either status, so nothing can slip in between
      // this and the lock; what CLOSED preserves is the ability to reopen
      // without ever having claimed the period was final.
      //
      // `closedAt`/`closedByFounderId` are written in the same statement, for
      // the same reason `lockedAt` is written with the lock: a period whose
      // status says CLOSED and whose row cannot say when or by whom is a
      // period the audit can only reconstruct by going and finding the event.
      const fiscalPeriod = await ctx.fiscalPeriodRepository.updateStatus(fiscalPeriodId, {
        status: 'CLOSED',
        closedAt: new Date(),
        closedByFounderId: founderId,
      });

      return { closeRun, fiscalPeriod, entries, plan, verification };
    });

    this.publish(() =>
      createEvent('close.entriesPosted', {
        closeRunId: result.closeRun.id,
        fiscalPeriodId,
        entryIds: result.entries.map((entry) => entry.id),
        postedByFounderId: founderId,
      }),
    );
    return result;
  }

  // ── Lock and reopen (FR-143, FR-144, TR-CLO-02) ────────────────────────

  async lockPeriod(fiscalPeriodId: string, founderId: string): Promise<FiscalPeriod> {
    const outstanding = (await this.getChecklist(fiscalPeriodId)).filter(
      (item) =>
        item.itemKey !== 'LOCK_PERIOD' && item.status !== 'COMPLETE' && item.status !== 'SKIPPED',
    );
    if (outstanding.length > 0) {
      throw new ConflictError(
        'The close checklist is not finished. Outstanding: ' +
          outstanding
            .map((item) => `${item.label}${item.blockerReason ? ` (${item.blockerReason})` : ''}`)
            .join('; '),
      );
    }

    const { fiscalPeriod, closeRunId } = await this.unitOfWork.runSerializable(async (ctx) => {
      const period = await this.requirePeriod(ctx, fiscalPeriodId);
      if (period.status !== 'CLOSED') {
        throw new ConflictError(
          `${formatPeriod(period)} is not finished yet — it is ${period.status}. Finish ` +
            'closing the month before locking it.',
        );
      }
      const run = await ctx.closeRunRepository.findInProgressForPeriod(fiscalPeriodId);
      if (!run) {
        throw new ConflictError(
          `Fiscal period ${formatPeriod(period)} has no close run in progress to complete.`,
        );
      }

      // TR-CLO-01 re-run. Not redundant with the check inside
      // postClosingEntries: adjusting entries may legitimately have landed
      // in between (a CLOSING period accepts them, and a CLOSED one does
      // not — but the period passed through CLOSING to get here), and the
      // lock is the point of no return. The gate that justifies the lock
      // must therefore be evaluated AT the lock, not remembered from
      // earlier.
      const incomeSummary = await ctx.accountResolver.resolve('INCOME_SUMMARY');
      const retainedEarnings = await ctx.accountResolver.resolve('RETAINED_EARNINGS');
      const verification = await this.verifyClose(ctx, period, incomeSummary, retainedEarnings);
      if (!verification.passed) {
        throw new IntegrityRuleViolationError(
          `The checks we run at the end of ${formatPeriod(period)} did not pass, so the month ` +
            'cannot be locked. Nothing was changed. What did not add up: ' +
            verification.checks
              .filter((c) => !c.passed)
              .map((c) => c.message)
              .join(' '),
          { verification, rule: 'TR-CLO-01' },
        );
      }

      const lockedAt = new Date();
      await ctx.closeRunRepository.update(run.id, {
        status: 'COMPLETED',
        completedAt: lockedAt,
        verificationResult: verification as unknown as Prisma.InputJsonValue,
      });
      const lockItem = await ctx.closeChecklistRepository.findByKey(run.id, 'LOCK_PERIOD');
      if (lockItem) {
        await ctx.closeChecklistRepository.update(lockItem.id, {
          status: 'COMPLETE',
          blockerReason: null,
          completedAt: lockedAt,
        });
      }

      // `lockedAt` is set in the same statement as the status, never after:
      // the INV-14 verification check keys its "written after the period was
      // sealed" comparison on exactly this timestamp, and a LOCKED period
      // with a null lockedAt is a period that check cannot judge at all.
      const updated = await ctx.fiscalPeriodRepository.updateStatus(fiscalPeriodId, {
        status: 'LOCKED',
        lockedAt,
        lockedByFounderId: founderId,
      });
      return { fiscalPeriod: updated, closeRunId: run.id };
    });

    this.publish(() =>
      createEvent('close.periodLocked', {
        closeRunId,
        fiscalPeriodId,
        lockedByFounderId: founderId,
      }),
    );
    return fiscalPeriod;
  }

  async reopenPeriod(
    fiscalPeriodId: string,
    founderId: string,
    reason: string,
  ): Promise<ReopenPeriodResult> {
    if (!reason.trim()) {
      // FR-144: reopening requires a reason. Both founders are privileged
      // (SEC-01 — N-FOS has exactly two, with identical access), so the
      // "privileged role" half of FR-144 is `requireFounder` at the route.
      throw new ValidationError(
        'Say why you are reopening this month. The reason is kept with the change so it can be ' +
          'explained later.',
        { rule: 'FR-144' },
      );
    }

    const result = await this.unitOfWork.runSerializable(async (ctx) => {
      const period = await this.requirePeriod(ctx, fiscalPeriodId);
      if (period.status !== 'CLOSED' && period.status !== 'LOCKED') {
        throw new ConflictError(
          `Fiscal period ${formatPeriod(period)} is ${period.status} — only a CLOSED or ` +
            'LOCKED period can be reopened.',
        );
      }

      const run = (await ctx.closeRunRepository.findAllForPeriod(fiscalPeriodId)).find(
        (candidate) => candidate.status !== 'ABANDONED',
      );
      if (!run) {
        throw new ConflictError(
          `Fiscal period ${formatPeriod(period)} has no close run to reverse.`,
        );
      }

      // CLOSING first, and this ordering is load-bearing: the reversals are
      // INSERTs into the period being reopened, and Trigger 10 rejects every
      // insert into a CLOSED or LOCKED period, including a reversal. Moving
      // the period to CLOSING (which admits `isClosing` entries, and a
      // reversal of a closing entry inherits that flag) is what makes the
      // reversal postable at all. `lockedAt` is cleared in the same step so
      // the period never sits in a state where its status says "not sealed"
      // and its timestamp says otherwise.
      await ctx.fiscalPeriodRepository.updateStatus(fiscalPeriodId, {
        status: 'CLOSING',
        lockedAt: null,
      });

      const closingEntries = await ctx.journalRepository.findManyBySource(
        CLOSE_SOURCE_TYPE,
        run.id,
      );
      const reversalEntries: JournalEntryWithLines[] = [];
      for (const entry of closingEntries) {
        const reversal = await this.journalPosting.reverseWithinTransaction(ctx, {
          originalEntryId: entry.id,
          createdByFounderId: founderId,
          reason: `Period reopened — ${reason} (TR-CLO-02)`,
          entryDate: period.periodEnd,
          // One shared provenance key across all of them: TR-CLO-02 says
          // "reverses the closing entries as a linked set", and a set is
          // only linked if something afterwards can still tell it was one.
          sourceType: CLOSE_REVERSAL_SOURCE_TYPE,
          sourceId: run.id,
        });
        reversalEntries.push(reversal.reversalOfOriginal);
      }

      const closeRun = await ctx.closeRunRepository.update(run.id, {
        status: 'ABANDONED',
        completedAt: new Date(),
      });
      // Every seal is cleared together with the status, and the reopen is
      // recorded ON THE ROW as well as in the audit chain. FR-144 asks for
      // actor and reason; before this the reason existed ONLY inside the
      // `close.periodReopened` event, so the period itself could not say the
      // figures behind it had ever been reopened, and anyone reading the row
      // had no way to know to go looking. `reopenedAt`/`reopenReason` hold
      // the LATEST reopen; the chained event remains the ordered history of
      // all of them.
      const fiscalPeriod = await ctx.fiscalPeriodRepository.updateStatus(fiscalPeriodId, {
        status: 'OPEN',
        closedAt: null,
        closedByFounderId: null,
        lockedAt: null,
        lockedByFounderId: null,
        reopenedAt: new Date(),
        reopenReason: reason,
      });

      return { fiscalPeriod, closeRun, reversalEntries, reason };
    });

    // TR-CLO-02's "records actor and reason in the audit trail": the event
    // is chained by events/audit-chain.subscriber.ts, which is how every
    // other audited action in this codebase reaches the hash chain. The
    // reversals themselves also chain independently as `journal.reversed`.
    this.publish(() =>
      createEvent('close.periodReopened', {
        closeRunId: result.closeRun.id,
        fiscalPeriodId,
        reopenedByFounderId: founderId,
        reason,
        reversalEntryIds: result.reversalEntries.map((entry) => entry.id),
      }),
    );
    return result;
  }

  async listCloseRuns(fiscalPeriodId: string): Promise<ClosePeriodRun[]> {
    return this.closeRuns.findAllForPeriod(fiscalPeriodId);
  }

  // ── Opening a fiscal year (FR-01, and FR-146's second half) ────────────

  /**
   * Generates a whole fiscal year's period grid in one transaction.
   *
   * Three rules, in the order they are checked, and each one exists because
   * breaking it produces a different kind of unusable books:
   *
   *  1. **The year must not already have periods.** Adding to an existing
   *     grid is how a year ends up with two granularities interleaved, and
   *     with a date that falls in two periods that both claim to be the
   *     period. Refusing makes a grid exactly one generation's output.
   *  2. **No period of the same granularity may already cover those dates.**
   *     This is the same rule the `fiscal_periods_no_overlap_*` constraints
   *     enforce, checked first only so the refusal can NAME the period in the
   *     way. The constraint remains the authority (A3) — this check races,
   *     the constraint does not, which is why both exist.
   *  3. **The grid is contiguous.** Not checked at all: `buildPeriodGrid` is
   *     a pure function whose slots abut by construction, and it is tested
   *     directly. There is nothing here that could produce a gap.
   *
   * A YEAR-granularity grid is one row, and that is a legitimate answer —
   * it is what the seed writes — but MONTH is the default, because FR-140
   * and PRD §17.6 describe a month-end close and a year opened as a single
   * period cannot be closed monthly.
   *
   * ── No domain event, and `_founderId` is unused because of it ──────────
   *
   * Every other write in this file publishes one. This deliberately does not
   * YET: `events/catalog.ts` is the single registry of event names and it
   * sits outside this change set, so `close.fiscalYearOpened` cannot be
   * declared without editing a file another workstream owns. The gap is
   * named rather than papered over by reusing an event that means something
   * else. Nothing FINANCIAL goes unrecorded by it — opening a year posts no
   * journal entry, and the period rows are themselves the record.
   */
  async openFiscalYear(input: OpenFiscalYearInput, _founderId: string): Promise<FiscalPeriod[]> {
    const periodType = input.periodType ?? 'MONTH';
    if (!Number.isInteger(input.fiscalYear)) {
      throw new ValidationError(`Fiscal year must be a whole year, not "${input.fiscalYear}".`);
    }

    const { start, end } = fiscalYearBounds(input.fiscalYear);

    return this.unitOfWork.runSerializable(async (ctx) => {
      const existing = await ctx.fiscalPeriodRepository.findByFiscalYear(input.fiscalYear);
      if (existing.length > 0) {
        throw new ConflictError(
          `Financial year ${describeFiscalYear(input.fiscalYear)} is already open — it has ` +
            `${existing.length} period(s), from ${formatDate(existing[0]!.periodStart)}. ` +
            'A year is opened once, as one grid; there is nothing to add to it.',
        );
      }

      const clashing = await ctx.fiscalPeriodRepository.findOverlapping(start, end, periodType);
      if (clashing.length > 0) {
        throw new ConflictError(
          `${formatPeriod(clashing[0]!)} already covers part of financial year ` +
            `${describeFiscalYear(input.fiscalYear)} at the same ${periodType.toLowerCase()} ` +
            'granularity. Two periods of one granularity cannot overlap.',
        );
      }

      const created = await ctx.fiscalPeriodRepository.createMany(
        buildPeriodGrid(input.fiscalYear, periodType).map((slot) => ({
          id: generateId(),
          periodStart: slot.periodStart,
          periodEnd: slot.periodEnd,
          periodType,
          fiscalYear: input.fiscalYear,
        })),
      );

      return created;
    });
  }

  // ── Year-end (FR-146) ──────────────────────────────────────────────────

  /**
   * Year-end: roll retained earnings forward and open the new fiscal year.
   *
   * ══ WHAT THIS POSTS: NOTHING. ══════════════════════════════════════════
   *
   * This is the whole of FR-146 and it is worth being blunt about, because
   * "roll retained earnings forward" reads like an instruction to post
   * something, and posting something is exactly the bug.
   *
   * Retained Earnings is a PERMANENT (real) account. It is not closed, not
   * reset, and not swept — that is what makes it permanent, and it is the
   * difference between it and the temporary accounts the four closing entries
   * do sweep. Those four entries have ALREADY moved this year's result into
   * it: step 3 put net income there, step 4 took distributions back out, and
   * post-close verification proved the arithmetic (INV-09: ΔRetained Earnings
   * = Net Income − Distributions).
   *
   * So the balance sitting in Retained Earnings on 30 June IS the balance
   * sitting in it on 1 July. Nothing carries it across; there is no boundary
   * for it to be carried across. An "opening entry" debiting last year's
   * Retained Earnings and crediting this year's would move the same money a
   * second time and double the equity — books that balance, and are wrong by
   * exactly one year's profit.
   *
   * ══ WHAT THIS DOES DO ═════════════════════════════════════════════════
   *
   *  1. Reads the carried-forward figures, so the founder can SEE that the
   *     new year opens where the old one ended, and so a test can assert it
   *     against hand-computed numbers.
   *  2. Opens the next fiscal year's grid, at the same granularity, so the
   *     business can keep posting. That — and only that — is the part FR-146
   *     adds beyond an ordinary close.
   *
   * Requires the period to be the LAST of its fiscal year and already CLOSED
   * or LOCKED. Rolling a year forward before its final period is closed would
   * report a carry-forward figure that the still-unposted closing entries are
   * about to change.
   */
  async rollForwardYearEnd(
    fiscalPeriodId: string,
    _founderId: string,
  ): Promise<YearEndRollforwardResult> {
    return this.unitOfWork.runSerializable(async (ctx) => {
      const period = await this.requirePeriod(ctx, fiscalPeriodId);

      if (period.fiscalYear === null) {
        throw new ValidationError(
          `${formatPeriod(period)} is not part of a financial year that was ever opened, so ` +
            'there is no year to roll forward. Periods created outside "open a financial ' +
            'year" carry no year label.',
          { rule: 'FR-146' },
        );
      }
      if (period.status !== 'CLOSED' && period.status !== 'LOCKED') {
        throw new ConflictError(
          `${formatPeriod(period)} is ${period.status}. A financial year is rolled forward ` +
            'once its final period is closed — before that, the closing entries that decide ' +
            'the figure being carried forward have not been recorded yet.',
        );
      }

      const { end: yearEnd } = fiscalYearBounds(period.fiscalYear);
      if (period.periodEnd.getTime() !== yearEnd.getTime()) {
        throw new ConflictError(
          `${formatPeriod(period)} is not the last period of financial year ` +
            `${describeFiscalYear(period.fiscalYear)}, which ends ${formatDate(yearEnd)}. ` +
            'Year-end runs on the final period of the year, once every earlier one is closed.',
        );
      }

      const stillOpen = (await ctx.fiscalPeriodRepository.findByFiscalYear(period.fiscalYear))
        .filter((candidate) => candidate.status !== 'CLOSED' && candidate.status !== 'LOCKED')
        .map(formatPeriod);
      if (stillOpen.length > 0) {
        throw new ConflictError(
          `${stillOpen.length} period(s) of financial year ` +
            `${describeFiscalYear(period.fiscalYear)} are not closed yet: ${stillOpen.join(', ')}. ` +
            'A year cannot be rolled forward while part of it is still open.',
        );
      }

      const nextFiscalYear = period.fiscalYear + 1;
      const { start: nextYearStart } = fiscalYearBounds(nextFiscalYear);
      const retainedEarnings = await ctx.accountResolver.resolve('RETAINED_EARNINGS');

      // Read BEFORE the grid is opened, so these figures describe the books
      // as the year ended rather than as they stand after this method has
      // finished touching them. (It touches nothing that could change them —
      // that is the point — but a figure read before is a figure that cannot
      // have been affected, which is a stronger statement than a comment.)
      const carryForward: YearEndCarryForward = {
        closingRetainedEarnings: await ctx.balanceEngine.getAccountBalance(
          retainedEarnings.id,
          period.periodEnd,
        ),
        openingRetainedEarnings: await ctx.balanceEngine.getAccountBalance(
          retainedEarnings.id,
          nextYearStart,
        ),
        closingEquity: await this.totalEquity(ctx, period.periodEnd),
        openingEquity: await this.totalEquity(ctx, nextYearStart),
      };

      // Idempotent rather than an error: a founder who already opened next
      // year by hand should still be able to finish year-end, and the
      // carry-forward figures above are the part they came for.
      const alreadyOpen = await ctx.fiscalPeriodRepository.findByFiscalYear(nextFiscalYear);
      const openedPeriods =
        alreadyOpen.length > 0
          ? []
          : await ctx.fiscalPeriodRepository.createMany(
              buildPeriodGrid(nextFiscalYear, period.periodType).map((slot) => ({
                id: generateId(),
                periodStart: slot.periodStart,
                periodEnd: slot.periodEnd,
                periodType: period.periodType,
                fiscalYear: nextFiscalYear,
              })),
            );

      return {
        fiscalYear: period.fiscalYear,
        nextFiscalYear,
        finalPeriod: period,
        openedPeriods,
        carryForward,
      };
    });
  }

  // ── Prior-period adjustment (FR-145, AC-188) ───────────────────────────

  /**
   * A correction to a sealed period, posted in the CURRENT open period and
   * carrying a reference to the period it relates to.
   *
   * ── Why this is not "reopen, fix, re-close" ────────────────────────────
   *
   * Reopening is available (TR-CLO-02) and is the wrong tool for a discovered
   * error: it reverses the closing entries, which changes figures that have
   * already been reported on. FR-145's rule is that history stands and the
   * correction is visible in the period it was discovered in. That is also
   * what Trigger 10 enforces — its own refusal message says so, in as many
   * words: "post the correction in the current open period as a prior-period
   * adjustment instead". This method is the thing that message points at.
   *
   * ── What actually keeps it out of the sealed period ────────────────────
   *
   * Trigger 10, at the database, with ERRCODE P0009. Not the check below.
   * The entry is flagged `isAdjusting`, and the carve-out that flag buys
   * applies to `CLOSING` and to nothing else — a `CLOSED` or `LOCKED` period
   * rejects it exactly as it rejects an ordinary posting. The service checks
   * are defence in depth (A3): they fail fast with a sentence a founder can
   * act on, and they are not what makes the rule true.
   *
   * ── The cross-reference ────────────────────────────────────────────────
   *
   * `sourceType`/`sourceId` (FR-46) carry it, rather than a new column: the
   * entry states its own provenance the same way every other engine's
   * entries do, so every existing reader — the timeline, the journal, the
   * accountant pack — surfaces it without being taught a new field.
   */
  async postPriorPeriodAdjustment(
    input: PriorPeriodAdjustmentInput,
    founderId: string,
  ): Promise<PriorPeriodAdjustmentResult> {
    if (!input.reason.trim()) {
      throw new ValidationError(
        'Say what this correction is putting right. A prior-period adjustment changes a figure ' +
          'that has already been reported, and the reason is kept with it permanently.',
        { rule: 'FR-145' },
      );
    }
    if (input.lines.length === 0) {
      throw new ValidationError('A prior-period adjustment needs at least one line.');
    }

    const entryDate = input.entryDate ?? new Date();

    return this.unitOfWork.runSerializable(async (ctx) => {
      const priorPeriod = await this.requirePeriod(ctx, input.priorFiscalPeriodId);
      if (priorPeriod.status !== 'CLOSED' && priorPeriod.status !== 'LOCKED') {
        throw new ConflictError(
          `${formatPeriod(priorPeriod)} is ${priorPeriod.status}, not closed. A prior-period ` +
            'adjustment is for a period that no longer accepts entries — this one still does, ' +
            'so record the correction in it directly.',
        );
      }

      const postedInPeriod = await ctx.fiscalPeriodRepository.findContaining(entryDate);
      if (!postedInPeriod) {
        throw new ConflictError(
          `No financial period covers ${formatDate(entryDate)}, so there is no open period ` +
            'for this correction to go in. Open the financial year first.',
        );
      }
      if (postedInPeriod.id === priorPeriod.id) {
        throw new ConflictError(
          `${formatDate(entryDate)} falls inside ${formatPeriod(priorPeriod)} — the very period ` +
            'being corrected. A prior-period adjustment is recorded in the CURRENT open ' +
            'period; that is what makes it an adjustment rather than a rewrite of history.',
        );
      }
      if (postedInPeriod.status === 'CLOSED' || postedInPeriod.status === 'LOCKED') {
        throw new ConflictError(
          `${formatPeriod(postedInPeriod)} — the period containing ${formatDate(entryDate)} — is ` +
            `${postedInPeriod.status}, so nothing can be recorded in it either. Date the ` +
            'correction in the period you are working in now.',
        );
      }

      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: input.entryType ?? CLOSING_ENTRY_TYPE,
        entryDate,
        createdByFounderId: founderId,
        reason:
          `Prior-period adjustment relating to ${formatPeriod(priorPeriod)} — ` +
          `${input.reason.trim()} (FR-145)`,
        // ADJUSTING, never CLOSING. `isClosing` is what `readClosingPlan`
        // excludes so a reopen can recompute the same net income, and what
        // `reverseWithinTransaction` propagates to a reversal. Marking a
        // correction as closing would take it out of the period's own net
        // income — the exact figure the correction is meant to move.
        isAdjusting: true,
        sourceType: PRIOR_PERIOD_ADJUSTMENT_SOURCE_TYPE,
        sourceId: priorPeriod.id,
        lines: input.lines,
      });

      return { entry, priorPeriod, postedInPeriod };
    });
  }

  /** Every EQUITY account summed as at one date, in the sign convention
   * Balance Engine already uses (positive when the account sits on its own
   * normal side, so a credit balance on a credit-normal equity account is
   * positive). Archived accounts included: retiring an account does not
   * remove the equity it holds, and leaving one out would report an opening
   * equity that does not match the closing equity it is compared against. */
  private async totalEquity(ctx: CloseWriteContext, asOf: Date): Promise<Prisma.Decimal> {
    const accounts = await ctx.accountRepository.findMany({
      type: 'EQUITY',
      includeArchived: true,
    });
    let total = new Prisma.Decimal(0);
    for (const account of accounts) {
      total = total.plus(await ctx.balanceEngine.getAccountBalance(account.id, asOf));
    }
    return total;
  }

  // ── Reading the period's temporary balances ────────────────────────────

  /**
   * Every temporary account and its movement over the period, EXCLUDING the
   * closing entries themselves.
   *
   * Excluding them is what lets this same read produce the same net income
   * before the close and after it. Called twice — once to build the entries,
   * once at lock time to re-verify — and it must agree with itself both
   * times or INV-09 becomes uncheckable the moment it starts mattering.
   *
   * Every account is included, not only the ones with a balance: INV-15
   * sweeps every temporary account, and a list filtered down to "the ones we
   * decided to close" would verify the close against its own assumptions.
   * The line builders drop the zero-movement ones, since a zero line is not
   * a line.
   */
  private async readClosingPlan(
    ctx: CloseWriteContext,
    period: FiscalPeriod,
  ): Promise<ClosingPlan> {
    // Archived accounts included deliberately: retiring an account does not
    // remove the balance it accumulated this period, and leaving it out
    // would post a close that INV-15 then fails.
    //
    // REVENUE and EXPENSE is the WHOLE temporary set, and that is the point.
    // Gains on disposal, interest income and other income are REVENUE
    // accounts (TRD §4.3), so they are swept here without being named. They
    // used to carry a sixth type, `OTHER`, which this query did not ask for
    // — so the Income Statement reported them as profit while the close left
    // them sitting in their accounts, retained earnings moved by less than
    // the published net income, and the difference rode into the next year
    // and compounded. INV-09 and INV-15 read the same two types this does,
    // so nothing ever reported it. Narrowing this predicate, or widening the
    // Income Statement's, reopens exactly that.
    const [revenueAccounts, expenseAccounts, founders] = await Promise.all([
      ctx.accountRepository.findMany({ type: 'REVENUE', includeArchived: true }),
      ctx.accountRepository.findMany({ type: 'EXPENSE', includeArchived: true }),
      ctx.founderRepository.findAll(),
    ]);

    const revenues = await this.readMovements(ctx, period, revenueAccounts);
    const expenses = await this.readMovements(ctx, period, expenseAccounts);

    const drawings: OwnerDrawingsMovement[] = [];
    for (const founder of founders) {
      // Per-owner role (TR-COA-03) — resolved for each owner, never
      // business-wide, and never by code (R-11).
      const account = await ctx.accountResolver.resolveForOwner('OWNER_DRAWINGS', founder.id);
      const [movement] = await this.readMovements(ctx, period, [account]);
      /* c8 ignore next */
      if (!movement) continue;
      drawings.push({ ...movement, founderId: founder.id, distribution: distributionOf(movement) });
    }

    return buildClosingPlan(revenues, expenses, drawings);
  }

  private async readMovements(
    ctx: CloseWriteContext,
    period: FiscalPeriod,
    accounts: Account[],
  ): Promise<TemporaryAccountMovement[]> {
    return Promise.all(
      accounts.map(async (account) => ({
        accountId: account.id,
        code: account.code,
        name: account.name,
        debitNormal: isDebitNormal(account.type),
        normalMovement: await this.movementExcludingClosing(ctx, account, period),
      })),
    );
  }

  /**
   * Period movement in the account's own normal direction, counting only
   * entries that are NOT part of a close.
   *
   * Balance Engine stays the source for the ordinary "movement over a
   * period" figure, and `verifyClose` below uses it directly for every
   * post-close assertion. There is deliberately no `isClosing` filter on
   * that interface: `isClosing` is a Close-Engine concept, and threading it
   * through the one method every balance in the system flows through would
   * put a close-specific flag in front of callers that have no business
   * knowing the close exists.
   *
   * So the filtered read is expressed here, over the same
   * `aggregateDebitCredit` primitive Balance Engine itself bottoms out in,
   * with the normal-direction sign taken from the SAME `debitNormal` flag
   * the closing lines are built from — so the two cannot disagree about
   * which way an account points, which is the failure this arrangement is
   * actually guarding against.
   */
  private async movementExcludingClosing(
    ctx: CloseWriteContext,
    account: Account,
    period: FiscalPeriod,
  ): Promise<Prisma.Decimal> {
    const { debit, credit } = await ctx.journalLineRepository.aggregateDebitCredit({
      accountId: account.id,
      journalEntry: {
        entryDate: { gte: period.periodStart, lte: period.periodEnd },
        isClosing: false,
      },
    });
    return isDebitNormal(account.type) ? debit.minus(credit) : credit.minus(debit);
  }

  // ── Post-close verification (TR-CLO-01) ────────────────────────────────

  /**
   * Asserts, against the ledger as it stands right now:
   *   1. every temporary account is zero for the period (INV-15);
   *   2. Income Summary is zero — SEPARATELY, see below;
   *   3. ΔRetained Earnings equals net income LESS distributions, exactly
   *      (INV-09).
   *
   * (2) is not folded into (1) and must never be. Income Summary is not a
   * revenue, expense or drawings account — it is typed EQUITY (TRD §4.3),
   * so it sits outside the set INV-15 sweeps, and a clearing balance left
   * sitting in it would pass every other check here. That is one of the few
   * ways a close can look successful and be wrong, which is exactly why it
   * gets its own line. Resolved by ROLE, so retyping the account from the
   * retired `OTHER` to EQUITY changed nothing about how it is found.
   *
   * (3)'s direction is the other trap. The identity is
   *   ΔRetained Earnings = Net Income − Distributions
   * equivalently  Net Income = ΔRetained Earnings + Distributions.
   * Stated the other way round it is false for any period with a
   * distribution — and an earlier draft of the project documents did state
   * it that way, which would have made this check REJECT a correct close.
   */
  private async verifyClose(
    ctx: CloseWriteContext,
    period: FiscalPeriod,
    incomeSummary: Account,
    retainedEarnings: Account,
  ): Promise<CloseVerificationResult> {
    const plan = await this.readClosingPlan(ctx, period);
    const checks: CloseVerificationCheck[] = [];

    // ── 1. INV-15 — every temporary account zero for the period ──────────
    // Read back through Balance Engine over ALL entries (closing ones
    // included), not from the plan's own figures: the plan says what the
    // close intended, and this has to say what the ledger actually holds.
    const outstanding: { code: string; name: string; movement: string }[] = [];
    for (const account of [...plan.revenues, ...plan.expenses, ...plan.drawings]) {
      const movement = await ctx.balanceEngine.getAccountMovementForPeriod(
        account.accountId,
        period.periodStart,
        period.periodEnd,
      );
      if (!movement.isZero()) {
        outstanding.push({
          code: account.code,
          name: account.name,
          movement: movement.toFixed(2),
        });
      }
    }
    checks.push({
      id: 'temporary-accounts-zero',
      name: 'Every temporary account is zero for the closed period (INV-15)',
      passed: outstanding.length === 0,
      message:
        outstanding.length === 0
          ? `All ${plan.revenues.length + plan.expenses.length + plan.drawings.length} temporary accounts are zero for ${formatPeriod(period)}.`
          : `${outstanding.length} temporary account(s) still carry a balance for ${formatPeriod(period)}: ` +
            outstanding.map((a) => `${a.code} ${a.name} (${a.movement})`).join(', '),
      details: outstanding,
    });

    // ── 2. Income Summary zero — separately and explicitly ───────────────
    const incomeSummaryBalance = await ctx.balanceEngine.getAccountMovementForPeriod(
      incomeSummary.id,
      period.periodStart,
      period.periodEnd,
    );
    checks.push({
      id: 'income-summary-zero',
      name: 'Income Summary is zero (TR-CLO-01)',
      passed: incomeSummaryBalance.isZero(),
      message: incomeSummaryBalance.isZero()
        ? `${incomeSummary.code} ${incomeSummary.name} is fully cleared.`
        : `${incomeSummary.code} ${incomeSummary.name} still holds ${incomeSummaryBalance.toFixed(2)} for ${formatPeriod(period)} — the clearing account did not clear.`,
      details: { balance: incomeSummaryBalance.toFixed(2) },
    });

    // ── 3. INV-09 — ΔRE = Net Income − Distributions, exactly ────────────
    const retainedEarningsChange = await ctx.balanceEngine.getAccountMovementForPeriod(
      retainedEarnings.id,
      period.periodStart,
      period.periodEnd,
    );
    const expectedChange = plan.netIncome.minus(plan.totalDistributions);
    checks.push({
      id: 'retained-earnings-roll-forward',
      name: 'Change in retained earnings equals net income less distributions (INV-09)',
      passed: retainedEarningsChange.equals(expectedChange),
      message: retainedEarningsChange.equals(expectedChange)
        ? `Retained earnings moved by ${retainedEarningsChange.toFixed(2)} = net income ${plan.netIncome.toFixed(2)} less distributions ${plan.totalDistributions.toFixed(2)}.`
        : `Retained earnings moved by ${retainedEarningsChange.toFixed(2)}, but net income ${plan.netIncome.toFixed(2)} less distributions ${plan.totalDistributions.toFixed(2)} is ${expectedChange.toFixed(2)} — off by ${retainedEarningsChange.minus(expectedChange).toFixed(2)}.`,
      details: {
        retainedEarningsChange: retainedEarningsChange.toFixed(2),
        netIncome: plan.netIncome.toFixed(2),
        distributions: plan.totalDistributions.toFixed(2),
        expectedChange: expectedChange.toFixed(2),
      },
    });

    return {
      passed: checks.every((check) => check.passed),
      checkedAt: new Date().toISOString(),
      netIncome: plan.netIncome.toFixed(2),
      distributions: plan.totalDistributions.toFixed(2),
      retainedEarningsChange: retainedEarningsChange.toFixed(2),
      incomeSummaryBalance: incomeSummaryBalance.toFixed(2),
      checks,
    };
  }

  // ── Blockers (FR-140: "each step shows status and blockers") ───────────

  /** One live blocker string per step key, or nothing for a step with no
   * precondition of its own. Named, never a bare boolean — the whole value
   * of the checklist is that it says what to go and fix. */
  private async computeStepBlockers(period: FiscalPeriod): Promise<Map<string, string>> {
    const blockers = new Map<string, string>();

    const unreconciled: string[] = [];
    for (const account of await this.moneyAccounts.findMany()) {
      const imports = await this.statementImports.findByMoneyAccount(account.id);
      const covered = imports.some(
        (statement) =>
          statement.status === 'COMPLETED' &&
          statement.periodStart <= period.periodEnd &&
          statement.periodEnd >= period.periodStart,
      );
      if (!covered) unreconciled.push(account.name);
    }
    if (unreconciled.length > 0) {
      blockers.set(
        'RECONCILE_MONEY_LOCATIONS',
        `${unreconciled.length} money location(s) have no completed reconciliation covering ` +
          `${formatPeriod(period)}: ${unreconciled.join(', ')}.`,
      );
    }

    const trialBalance = await this.balances.getTrialBalanceTotals(period.periodEnd);
    if (!trialBalance.balanced) {
      blockers.set(
        'REVIEW_ADJUSTED_TRIAL_BALANCE',
        `The trial balance does not balance as of ${formatDate(period.periodEnd)}: debits ` +
          `${trialBalance.totalDebit.toFixed(2)} against credits ${trialBalance.totalCredit.toFixed(2)}.`,
      );
    }

    // REVIEW_STATEMENTS, POST_CLOSING_ENTRIES and LOCK_PERIOD have no
    // precondition of their own — all three are gated entirely by the steps
    // before them, which the dependency pass in getChecklist reports.
    return blockers;
  }

  // ── Shared helpers ─────────────────────────────────────────────────────

  private async requirePeriod(
    ctx: CloseWriteContext,
    fiscalPeriodId: string,
  ): Promise<FiscalPeriod> {
    const period = await ctx.fiscalPeriodRepository.findById(fiscalPeriodId);
    if (!period) throw new NotFoundError(`Fiscal period ${fiscalPeriodId} does not exist`);
    return period;
  }

  /** The run a checklist question is about: the one in progress, or — once
   * the period is locked and its run COMPLETED — the most recent one, so a
   * finished close can still be shown. */
  private async currentRun(fiscalPeriodId: string): Promise<ClosePeriodRun> {
    const inProgress = await this.closeRuns.findInProgressForPeriod(fiscalPeriodId);
    if (inProgress) return inProgress;
    const [latest] = await this.closeRuns.findAllForPeriod(fiscalPeriodId);
    if (!latest) {
      throw new NotFoundError(
        'This month has not been closed, and no close has been started for it. Start closing ' +
          'the month first.',
      );
    }
    return latest;
  }

  /** POST-COMMIT ONLY, and best-effort: the transaction has already
   * resolved before any event exists, and a publishing problem must never
   * surface into the financial operation that already committed. Same rule
   * and same reasoning as JournalPostingService.publishPosted. */
  private publish(build: () => Parameters<EventPublisher['publish']>[0]): void {
    try {
      this.events.publish(build());
    } catch {
      // Deliberately swallowed — see the doc comment.
    }
  }
}

/** ASSET and EXPENSE are debit-normal; everything else (LIABILITY, EQUITY,
 * REVENUE) is credit-normal. Standard double-entry, matching Balance
 * Engine's own `isDebitNormal` exactly — and it must, because
 * `movementExcludingClosing` above computes a figure Balance Engine's
 * `getAccountMovementForPeriod` is compared against in `verifyClose`. */
function isDebitNormal(accountType: string): boolean {
  return accountType === 'ASSET' || accountType === 'EXPENSE';
}

function isEngineOwned(itemKey: string): boolean {
  return (ENGINE_OWNED_CHECKLIST_ITEMS as readonly string[]).includes(itemKey);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatPeriod(period: FiscalPeriod): string {
  return `${formatDate(period.periodStart)} to ${formatDate(period.periodEnd)}`;
}

/** "2026–27". A fiscal year is labelled by the calendar year it starts in
 * (see fiscal-year.ts), and a founder reading "financial year 2026" for a
 * period ending in June 2027 has every reason to think it is wrong — so
 * every message names both halves. */
function describeFiscalYear(fiscalYear: number): string {
  return `${fiscalYear}–${String((fiscalYear + 1) % 100).padStart(2, '0')}`;
}

export const closeService = new CloseServiceImpl();

export {
  CLOSE_SOURCE_TYPE,
  CLOSE_REVERSAL_SOURCE_TYPE,
  CLOSING_ENTRY_TYPE,
  PRIOR_PERIOD_ADJUSTMENT_SOURCE_TYPE,
};
