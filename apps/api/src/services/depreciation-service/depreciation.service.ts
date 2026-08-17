import { Prisma, type Asset, type DepreciationSchedule } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { AppError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../../repositories/shared/query-client.js';
import { assetRepository } from '../../repositories/asset-repository/asset.repository.js';
import type { AssetRepository } from '../../repositories/asset-repository/types.js';
import { depreciationScheduleRepository } from '../../repositories/depreciation-schedule-repository/depreciation-schedule.repository.js';
import type { DepreciationScheduleRepository } from '../../repositories/depreciation-schedule-repository/types.js';
import { assetUnitOfWork } from '../../repositories/asset-unit-of-work/asset-unit-of-work.js';
import type { AssetUnitOfWork } from '../../repositories/asset-unit-of-work/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import {
  journalPostingService,
  rethrowKnownOrMapDatabaseError,
} from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines, JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import {
  accumulatedDepreciationFor,
  ASSET_SOURCE_TYPE,
} from '../asset-register-service/accumulated-depreciation.js';
import { fiscalYearBounds, fiscalYearOf } from '../close-service/fiscal-year.js';
import { generateSchedule, startOfUtcDay } from './schedule.js';
import { computeDisposal } from './disposal.js';
import { explainTerm } from './term-explanation.js';
import type {
  AssetScheduleCategory,
  AssetScheduleFigures,
  AssetScheduleLine,
  AssetScheduleReport,
  AssetScheduleReportInput,
  AssetWithSchedule,
  DepreciationService,
  DisposalPreview,
  FailedPeriod,
  PostDepreciationResult,
  PostDuePeriodsInput,
  PostedPeriod,
  ReviseTermsInput,
  SkippedPeriod,
} from './types.js';

const { Decimal } = Prisma;
const ZERO = new Decimal(0);

/**
 * The Depreciation Engine (TRD §5.5, FR-112…FR-116, FR-120…FR-123).
 *
 * ── The stamp this whole module exists to get right ─────────────────────
 *
 * Every entry posted here carries `sourceType: 'ASSET'` and
 * `sourceId: <the depreciating asset's id>`. That is not decoration and it
 * is not merely FR-46's origin requirement: it is the CONTRACT
 * `asset-register-service/accumulated-depreciation.ts` was written
 * against, spelled out at length in that file under the heading "THE
 * CONTRACT A FUTURE DEPRECIATION ENGINE MUST HONOUR". That reader
 * attributes accumulated depreciation to one asset by filtering the shared
 * contra account down to entries carrying this exact pair. An engine that
 * posted without it would leave the reader returning zero, and every
 * disposal would silently measure gain or loss against ORIGINAL COST
 * again — which is Document 5 AUD-07, the defect that file was built to
 * close. `ASSET_SOURCE_TYPE` is imported from there rather than respelled
 * so the two cannot drift.
 */
export class DepreciationServiceImpl implements DepreciationService {
  constructor(
    private readonly assets: AssetRepository = assetRepository,
    private readonly schedules: DepreciationScheduleRepository = depreciationScheduleRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly assetUow: AssetUnitOfWork = assetUnitOfWork,
    private readonly events: EventPublisher = eventBus,
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    private readonly resolver: AccountResolver = accountResolver,
    /** Used only by the FR-116/FR-123 report, which is a read-only
     * cross-asset aggregation and would be dozens of round trips as
     * repository calls. Appended last, following this codebase's
     * append-only constructor convention. */
    private readonly db: QueryClient = defaultPrisma,
  ) {}

  // ── FR-113: the whole plan, before anything posts ─────────────────────

  async getSchedule(assetId: string): Promise<AssetWithSchedule> {
    const asset = await this.requireAsset(assetId);
    return {
      asset,
      schedule: await this.schedules.findByAssetId(assetId),
      term: explainTerm(asset),
    };
  }

  // ── FR-114: post every period that has ended ──────────────────────────

  /**
   * ── Why each period posts in its OWN transaction ───────────────────────
   *
   * A monthly run across forty assets is forty independent facts. Wrapping
   * them in one transaction would mean a single asset whose period falls
   * inside a LOCKED month — Trigger 10 refuses it, correctly — takes the
   * other thirty-nine down with it, and the operator sees one failure
   * instead of one failure and thirty-nine successes. Worse, the next run
   * would try the same forty and fail the same way, forever.
   *
   * So each row is posted and linked in its own SERIALIZABLE transaction,
   * failures are collected per row, and the run reports all three outcomes.
   * The atomicity that actually matters is preserved exactly: the ENTRY and
   * the LINK share a transaction, which is the pair that must never come
   * apart.
   */
  async postDuePeriods(input: PostDuePeriodsInput): Promise<PostDepreciationResult> {
    const onOrBefore = startOfUtcDay(input.onOrBefore);
    const due = await this.schedules.findDuePeriods({
      onOrBefore,
      assetId: input.assetId,
      limit: input.limit,
    });

    const posted: PostedPeriod[] = [];
    const skipped: SkippedPeriod[] = [];
    const failed: FailedPeriod[] = [];

    for (const row of due) {
      const asset = await this.assets.findById(row.assetId);
      if (!asset) {
        // Impossible while the foreign key holds; reported rather than
        // thrown so one impossible row cannot stop the other thirty-nine.
        failed.push({
          scheduleId: row.id,
          assetId: row.assetId,
          assetName: '(unknown)',
          periodNumber: row.periodNumber,
          periodEnd: row.periodEnd,
          message: 'The asset this schedule belongs to no longer exists.',
        });
        continue;
      }

      try {
        const outcome = await this.postRow(asset, row);
        if (outcome === null) {
          // Another run took it between the query and the write. Not a
          // failure and not a skip — nothing was due after all, which is
          // exactly what TR-JOB-01 promises a concurrent second run sees.
          continue;
        }
        if ('amount' in outcome) posted.push(outcome);
        else skipped.push(outcome);
      } catch (error) {
        failed.push({
          scheduleId: row.id,
          assetId: asset.id,
          assetName: asset.name,
          periodNumber: row.periodNumber,
          periodEnd: row.periodEnd,
          message: error instanceof AppError ? error.message : String(error),
        });
      }
    }

    return {
      posted,
      skipped,
      failed,
      remaining: await this.schedules.countDuePeriods({ onOrBefore, assetId: input.assetId }),
    };
  }

  async postOnePeriod(scheduleId: string): Promise<PostedPeriod | SkippedPeriod | null> {
    const row = await this.schedules.findById(scheduleId);
    if (!row) throw new NotFoundError(`Depreciation schedule row ${scheduleId} does not exist`);
    // A row that has already posted is a NO-OP, not an error — the same
    // answer a second run of the job gets, and for the same reason: "post
    // this period" is a request for a state, not for an action.
    if (row.status !== 'SCHEDULED') return null;

    const asset = await this.requireAsset(row.assetId);
    return this.postRow(asset, row);
  }

  /**
   * One period: post the entry and link the row, in ONE transaction.
   *
   * Returns `null` when the row was taken by a concurrent run between the
   * read and the write. That is deliberately not an exception here (it is
   * one in `LoanService.accrueInterest`, which serves an interactive
   * caller who asked for a specific thing and deserves to be told it did
   * not happen): this path is driven by a cron job that has just been told
   * the work is already done, which is the outcome it wanted.
   */
  private async postRow(
    asset: Asset,
    row: DepreciationSchedule,
  ): Promise<PostedPeriod | SkippedPeriod | null> {
    // A period whose amount is exactly 0.00 posts nothing. The posting
    // gateway rejects an entry whose every line is zero (V-02), and rightly
    // so — but the row must still be closed or the job retries it forever,
    // so it is SKIPPED, which is what AdjustmentStatus's third value is for.
    // This is a real case, not a defensive one: units-of-production plans a
    // month with no output, and double-declining floors to zero once book
    // value is small enough.
    if (row.depreciationAmount.isZero()) {
      const closed = await this.schedules.markSkipped(row.id);
      if (!closed) return null;
      return {
        scheduleId: row.id,
        assetId: asset.id,
        assetName: asset.name,
        periodNumber: row.periodNumber,
        periodEnd: row.periodEnd,
        reason:
          'This period depreciates nothing, so there is no entry to post. The period is closed so the job moves on.',
      };
    }

    const isIntangible = asset.assetClass === 'INTANGIBLE';
    const word = isIntangible ? 'Amortization' : 'Depreciation';

    let entry: JournalEntryWithLines | undefined;
    let completedAsset = false;

    let result: PostedPeriod | null;
    try {
      result = await this.assetUow.runSerializable(async (ctx) => {
        // Document 1's rule for the passage of time over a long-lived
        // asset. Two lines, and note what is NOT here: no money moves, on
        // either side. That is the whole point of the entry — the cash left
        // when the asset was bought, and this is the slow recognition that
        // some of it has been used up.
        //
        //   Dr Depreciation/Amortization Expense
        //   Cr Accumulated Depreciation/Amortization   (a CONTRA-asset)
        //
        // Both accounts come from the ASSET ROW, where they were pinned by
        // role at acquisition — see the Asset model for why they are pinned
        // rather than re-resolved on every one of 240 monthly postings.
        const posted = await this.journalPosting.postWithinTransaction(ctx, {
          entryType: 'EXPENSE',
          // Dated the PERIOD's own end, never today. Depreciation belongs
          // to the month it was incurred in; posting March's depreciation
          // with an April date would misstate both months' profit and would
          // make a backlog run land every arrear on one day.
          entryDate: row.periodEnd,
          // A cron job holds no user's credentials. The asset's own
          // acquirer is the attributed actor, exactly as LoanService
          // attributes an interest accrual to the loan's creator.
          createdByFounderId: asset.createdByFounderId,
          reason: `${word} (period ${row.periodNumber}): ${asset.assetNumber} ${asset.name}`,
          // THE STAMP. See this class's header — without this exact pair,
          // accumulated-depreciation.ts returns zero and every disposal is
          // wrong.
          sourceType: ASSET_SOURCE_TYPE,
          sourceId: asset.id,
          // TR-ADJ-02: depreciation is an ADJUSTING entry. Trigger 10 reads
          // the flag — it is what lets the period's depreciation still land
          // while that period is being CLOSED, when ordinary postings are
          // already shut out. A close that could not post its own
          // depreciation would be a close that cannot happen.
          isAdjusting: true,
          lines: [
            { accountId: asset.expenseAccountId, debit: row.depreciationAmount },
            { accountId: asset.accumulatedAccountId, credit: row.depreciationAmount },
          ],
        });
        entry = posted;

        const postedAt = new Date();
        const linked = await ctx.depreciationScheduleRepository.markPosted(row.id, {
          journalEntryId: posted.id,
          postedAt,
        });
        if (!linked) {
          // Taken by another run between this transaction's read and this
          // write. Throwing rolls the entry we just posted back out WITH
          // it, which is exactly why the post and the link share one
          // transaction. Caught immediately below and turned into `null`.
          throw new ConcurrentlyPostedError();
        }

        // TR-DEP-01's terminal state. `closingBookValue` reaching salvage
        // is the schedule's own statement that this asset is finished — a
        // fact about the plan, checked against the plan, rather than a
        // period count that a regenerated schedule would invalidate.
        if (row.closingBookValue.equals(asset.salvageValue)) {
          completedAsset = await ctx.assetRepository.markFullyDepreciated(asset.id);
        }

        return {
          scheduleId: row.id,
          assetId: asset.id,
          assetNumber: asset.assetNumber,
          assetName: asset.name,
          periodNumber: row.periodNumber,
          periodEnd: row.periodEnd,
          amount: row.depreciationAmount,
          entryId: posted.id,
          referenceNumber: posted.referenceNumber,
          completedAsset,
        };
      });
    } catch (error) {
      if (error instanceof ConcurrentlyPostedError) return null;
      // Same reasoning as every other composed write in this codebase: a
      // trigger rejection (fiscal period lock PL-01, the Two-Check Rule)
      // must surface as its own 422 rather than a generic 500 — and here it
      // must also be an AppError so `postDuePeriods` can report its MESSAGE
      // per row instead of a stack trace.
      throw rethrowKnownOrMapDatabaseError(error);
    }

    if (entry) this.publishPosted(entry, asset);
    return result;
  }

  // ── TRD §4.10: controlled regeneration ────────────────────────────────

  /**
   * Revise an asset's depreciation terms and rebuild the plan around them.
   *
   * ── The rule, and why it is enforced twice ────────────────────────────
   *
   * §4.10: "Regenerating a schedule after entries have posted is a
   * controlled operation that PRESERVES POSTED ROWS and recalculates only
   * future ones."
   *
   * A posted row is the plan that a real, immutable journal entry was made
   * from. Rewriting it would leave the entry in the ledger explained by a
   * row that no longer describes it. So:
   *
   *   - the regeneration starts at `highestPostedPeriodNumber + 1`;
   *   - `deleteUnpostedFrom` refuses to touch a POSTED row regardless of
   *     what it is asked to delete.
   *
   * Two independent guards for one rule, because the failure is silent and
   * destroys the only record of what an entry was for.
   *
   * ── Where the new plan STARTS from ───────────────────────────────────
   *
   * Not from cost. From the book value the posted rows actually left
   * behind, and over the periods that remain. Regenerating from cost would
   * re-depreciate everything already written off — TR-DEP-01's ceiling
   * breached on the first posting afterwards, and INV-13 would be the thing
   * that told you.
   */
  async reviseTerms(input: ReviseTermsInput): Promise<AssetWithSchedule> {
    const asset = await this.requireAsset(input.assetId);
    if (asset.disposalJournalEntryId) {
      throw new ValidationError('Cannot change the depreciation terms of a disposed asset');
    }
    if (asset.archivedAt) {
      throw new ValidationError('Cannot change the depreciation terms of an archived asset');
    }
    // FR-121, in a founder's words. Document 8 §13.3 V-01 keeps the rule id
    // and the accounting vocabulary out of anything shown on screen.
    if (
      asset.assetClass === 'INTANGIBLE' &&
      input.depreciationMethod !== 'STRAIGHT_LINE' &&
      input.depreciationMethod !== 'NONE'
    ) {
      throw new ValidationError(
        'Patents, software and licences are always written off evenly, the same amount every month. Choose that, or None if it never loses value.',
      );
    }
    if (asset.assetClass === 'TANGIBLE' && input.legalLifeMonths != null) {
      throw new ValidationError(
        'A legal life belongs to an intangible asset. A tangible asset has only a useful life.',
      );
    }

    const salvageValue = new Decimal(input.salvageValue);
    const totalExpectedUnits =
      input.totalExpectedUnits == null ? null : new Decimal(input.totalExpectedUnits);

    if (salvageValue.greaterThan(asset.cost)) {
      throw new ValidationError('A salvage value cannot be greater than the asset cost');
    }

    const alreadyPosted = await this.schedules.highestPostedPeriodNumber(input.assetId);
    const remainingPeriods = input.usefulLifeMonths - alreadyPosted;
    if (input.depreciationMethod !== 'NONE' && remainingPeriods < 1) {
      throw new ValidationError(
        `${alreadyPosted} month(s) of this item's value have already been recorded. A useful life ` +
          `of ${input.usefulLifeMonths} month(s) would leave nothing to write off — choose a ` +
          'longer life, or set it to None to stop here.',
      );
    }

    // Where the posted rows actually left the asset. Read from the last
    // POSTED row rather than recomputed, so the new plan continues from
    // what really happened rather than from what the old plan predicted.
    const existing = await this.schedules.findByAssetId(input.assetId);
    const lastPosted = [...existing].reverse().find((r) => r.status === 'POSTED');
    const openingBookValue = lastPosted?.closingBookValue ?? asset.cost;
    const alreadyAccumulated = lastPosted?.accumulatedDepreciation ?? ZERO;

    if (salvageValue.greaterThan(openingBookValue)) {
      throw new ValidationError(
        `This asset's book value is already ${openingBookValue.toFixed(2)}. A salvage value of ` +
          `${salvageValue.toFixed(2)} is above it, which would mean depreciation running backwards.`,
      );
    }

    // The new tail, generated from the REMAINING book value over the
    // REMAINING periods. `inServiceDate` is shifted forward by the periods
    // already posted so period 1 of this plan is the month after the last
    // one that posted — the row numbers are then offset back onto the
    // asset's own numbering below.
    const tail =
      input.depreciationMethod === 'NONE'
        ? []
        : generateSchedule({
            cost: openingBookValue,
            salvageValue,
            usefulLifeMonths: remainingPeriods,
            legalLifeMonths:
              input.legalLifeMonths == null
                ? null
                : Math.max(input.legalLifeMonths - alreadyPosted, 1),
            inServiceDate: monthsAfter(asset.inServiceDate, alreadyPosted),
            method: input.depreciationMethod,
            totalExpectedUnits,
          });

    await this.assetUow.runSerializable(async (ctx) => {
      await ctx.depreciationScheduleRepository.deleteUnpostedFrom(input.assetId, alreadyPosted + 1);
      await ctx.assetRepository.reviseDepreciationTerms(input.assetId, {
        salvageValue,
        usefulLifeMonths: input.usefulLifeMonths,
        legalLifeMonths: input.legalLifeMonths,
        depreciationMethod: input.depreciationMethod,
        totalExpectedUnits,
      });
      await ctx.depreciationScheduleRepository.createMany(
        tail.map((period) => ({
          id: generateId(),
          assetId: input.assetId,
          // Offset back onto the asset's own numbering: this tail's period
          // 1 is the asset's period `alreadyPosted + 1`, so the schedule
          // reads as one continuous sequence rather than restarting at 1
          // every time the terms are revised.
          periodNumber: period.periodNumber + alreadyPosted,
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          openingBookValue: period.openingBookValue,
          depreciationAmount: period.depreciationAmount,
          // Continued from what has already POSTED, not restarted — this
          // column is the running total across the asset's whole life and
          // the FR-116 report reads it as such.
          accumulatedDepreciation: alreadyAccumulated.plus(period.accumulatedDepreciation),
          closingBookValue: period.closingBookValue,
          unitsThisPeriod: period.unitsThisPeriod,
          governingLife: period.governingLife,
        })),
      );
    });

    this.events.publish(createEvent('asset.updated', { assetId: input.assetId, name: asset.name }));

    return this.getSchedule(input.assetId);
  }

  // ── TR-DEP-03 / FR-115: the disposal preview ──────────────────────────

  async previewDisposal(assetId: string, proceeds: string): Promise<DisposalPreview> {
    const asset = await this.requireAsset(assetId);
    const amount = new Decimal(proceeds);
    if (amount.lessThan(0)) {
      throw new ValidationError('Disposal proceeds cannot be negative');
    }

    // The SAME reader `disposeAsset` uses, so the preview and the posting
    // cannot disagree about the one figure the whole calculation turns on.
    const accumulated = await accumulatedDepreciationFor(
      asset.id,
      asset.accumulatedAccountId,
      this.journalLines,
    );

    return { assetId: asset.id, ...computeDisposal(asset.cost, accumulated, amount) };
  }

  // ── FR-116 / FR-123: the supporting schedule ──────────────────────────

  /**
   * "Cost, additions, disposals, depreciation, accumulated depreciation and
   * net book value per category — the supporting schedule an accountant
   * expects."
   *
   * ── Where each column comes from, and why they differ ─────────────────
   *
   * `cost`, `additions` and `disposals` are facts about the REGISTER: what
   * was bought, and when. `depreciationForPeriod` and
   * `accumulatedDepreciation` are facts about the LEDGER, read through the
   * same `sourceType`/`sourceId` attribution disposal uses. That split is
   * A2 applied honestly rather than uniformly: the acquisition cost is not
   * derivable from journal lines once several assets share account 1500,
   * and accumulated depreciation must not be read from the schedule,
   * because the schedule is a PLAN and a plan can be ahead of what actually
   * posted.
   *
   * The consequence is the point: this report cannot show depreciation the
   * ledger does not hold. A schedule with twelve SCHEDULED rows and nothing
   * posted reports zero here, which is the truth.
   */
  async getAssetScheduleReport(input: AssetScheduleReportInput = {}): Promise<AssetScheduleReport> {
    const asOf = startOfUtcDay(input.asOf ?? new Date());
    const from = startOfUtcDay(input.from ?? fiscalYearBounds(fiscalYearOf(asOf)).start);
    const assetClass = input.assetClass ?? 'TANGIBLE';

    const rows = await this.db.$queryRaw<
      {
        asset_id: string;
        asset_number: string;
        name: string;
        method: AssetScheduleLine['method'];
        category_id: string;
        category_name: string;
        cost: Prisma.Decimal;
        purchase_date: Date;
        disposal_date: Date | null;
        accumulated: Prisma.Decimal;
        depreciation_for_period: Prisma.Decimal;
      }[]
    >`
      SELECT a.id                    AS asset_id,
             a.asset_number,
             a.name,
             a.depreciation_method   AS method,
             c.id                    AS category_id,
             c.name                  AS category_name,
             a.cost,
             a.purchase_date,
             a.disposal_date,
             COALESCE((
               SELECT SUM(jl.credit - jl.debit)
                 FROM journal_lines jl
                 JOIN journal_entries je ON je.id = jl.journal_entry_id
                WHERE jl.account_id = a.accumulated_account_id
                  AND je.source_type = 'ASSET'
                  AND je.source_id = a.id
                  AND je.entry_date <= ${asOf}::date
             ), 0)::numeric(18,2)    AS accumulated,
             COALESCE((
               SELECT SUM(jl.credit - jl.debit)
                 FROM journal_lines jl
                 JOIN journal_entries je ON je.id = jl.journal_entry_id
                WHERE jl.account_id = a.accumulated_account_id
                  AND je.source_type = 'ASSET'
                  AND je.source_id = a.id
                  AND je.entry_date >= ${from}::date
                  AND je.entry_date <= ${asOf}::date
             ), 0)::numeric(18,2)    AS depreciation_for_period
        FROM assets a
        JOIN asset_categories c ON c.id = a.category_id
       WHERE a.asset_class = ${assetClass}::"AssetClass"
         AND a.archived_at IS NULL
         -- An asset bought after the reporting date is not on this
         -- schedule at all: it did not exist yet.
         AND a.purchase_date <= ${asOf}::date
       ORDER BY c.name, a.asset_number
    `;

    const byCategory = new Map<string, AssetScheduleCategory>();

    for (const row of rows) {
      // Disposed BEFORE the window opened: gone, and not this period's
      // disposal either. Excluded entirely rather than shown at zero.
      const disposedBeforeWindow = row.disposal_date !== null && row.disposal_date < from;
      if (disposedBeforeWindow) continue;

      const disposedInWindow = row.disposal_date !== null && row.disposal_date <= asOf;
      const acquiredInWindow = row.purchase_date >= from;

      // Cost is what is still HELD at the as-of date. A disposal inside the
      // window shows in the `disposals` column and contributes nothing to
      // the closing cost — which is what makes the columns add up the way
      // an accountant reads them: opening + additions − disposals = closing.
      const held = !disposedInWindow;

      const figures: AssetScheduleFigures = {
        cost: held ? row.cost : ZERO,
        additions: acquiredInWindow && held ? row.cost : ZERO,
        disposals: disposedInWindow ? row.cost : ZERO,
        depreciationForPeriod: row.depreciation_for_period,
        accumulatedDepreciation: held ? row.accumulated : ZERO,
        netBookValue: held ? row.cost.minus(row.accumulated) : ZERO,
      };

      const line: AssetScheduleLine = {
        assetId: row.asset_id,
        assetNumber: row.asset_number,
        name: row.name,
        method: row.method,
        ...figures,
      };

      let category = byCategory.get(row.category_id);
      if (!category) {
        category = {
          categoryId: row.category_id,
          categoryName: row.category_name,
          assets: [],
          ...zeroFigures(),
        };
        byCategory.set(row.category_id, category);
      }
      category.assets.push(line);
      addInto(category, figures);
    }

    const categories = [...byCategory.values()];
    const totals = zeroFigures();
    for (const category of categories) addInto(totals, category);

    return {
      asOf,
      assetClass,
      title: assetClass === 'INTANGIBLE' ? 'Intangible Assets Schedule' : 'Fixed Asset Schedule',
      categories,
      totals,
    };
  }

  // ── shared ────────────────────────────────────────────────────────────

  private async requireAsset(assetId: string): Promise<Asset> {
    const asset = await this.assets.findById(assetId);
    if (!asset) throw new NotFoundError(`Asset ${assetId} does not exist`);
    return asset;
  }

  /** Best-effort, post-commit only — `postWithinTransaction` never
   * publishes anything on its own, so `journal.posted` is republished here
   * so Dashboard/Timeline/Audit Trail see this entry like any other normal
   * posting (the same reasoning as AssetRegisterService's own publishers). */
  private publishPosted(entry: JournalEntryWithLines, asset: Asset): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
          entryType: entry.entryType,
          createdByFounderId: asset.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }
}

/**
 * Thrown and caught entirely inside `postRow`, never escaping this module.
 * Its only job is to roll the just-posted entry back out of the same
 * transaction that linked it — the row was taken by a concurrent run, and
 * an entry with no schedule row pointing at it would be depreciation the
 * register cannot account for.
 *
 * Deliberately NOT an AppError: it is not a condition any caller responds
 * to, and turning it into a 409 the way `LoanService.accrueInterest` does
 * would be wrong here, because the caller is a cron job that has just been
 * told the work is already done.
 */
class ConcurrentlyPostedError extends Error {
  constructor() {
    super('This depreciation period was posted by another run.');
    this.name = 'ConcurrentlyPostedError';
  }
}

/** Whole calendar months after a date, clamped to the last day of the
 * target month — the same rule `schedule.ts` uses, applied here to move an
 * in-service date forward past the periods that have already posted. */
function monthsAfter(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + months, Math.min(day, lastDay)));
}

function zeroFigures(): AssetScheduleFigures {
  return {
    cost: ZERO,
    additions: ZERO,
    disposals: ZERO,
    depreciationForPeriod: ZERO,
    accumulatedDepreciation: ZERO,
    netBookValue: ZERO,
  };
}

/** Accumulate one set of figures into another, in place. Written out
 * rather than done with a reduce over Object.keys so the compiler checks
 * that every column is actually summed — a missing one would silently
 * report a total of zero for that column and nothing would fail. */
function addInto(target: AssetScheduleFigures, source: AssetScheduleFigures): void {
  target.cost = target.cost.plus(source.cost);
  target.additions = target.additions.plus(source.additions);
  target.disposals = target.disposals.plus(source.disposals);
  target.depreciationForPeriod = target.depreciationForPeriod.plus(source.depreciationForPeriod);
  target.accumulatedDepreciation = target.accumulatedDepreciation.plus(
    source.accumulatedDepreciation,
  );
  target.netBookValue = target.netBookValue.plus(source.netBookValue);
}

export const depreciationService = new DepreciationServiceImpl();
