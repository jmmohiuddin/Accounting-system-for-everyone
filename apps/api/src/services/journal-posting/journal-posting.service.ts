import { Prisma } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { AppError, ValidationError } from '../../errors/AppError.js';
import { mapDatabaseError } from '../../errors/LedgerErrors.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { journalUnitOfWork } from '../../repositories/journal-unit-of-work/journal-unit-of-work.js';
import { formatTaka } from '../shared/error-copy.js';
import type {
  JournalUnitOfWork,
  JournalWriteContext,
} from '../../repositories/journal-unit-of-work/types.js';
import type {
  JournalEntryWithLines,
  JournalLineInput,
  JournalPostingService,
  PostJournalEntryInput,
  ReverseJournalEntryInput,
  ReversalResult,
} from './types.js';

/**
 * The single gateway to journal_entries/journal_lines (Development
 * Specification §2.1, §2.2). Nothing else in this codebase may call
 * `journalRepository.create()` or `journalLineRepository.create()`
 * directly — every other service (Transaction Engine, Equity Engine, and
 * everything built on top of them) posts through this class.
 *
 * What this class does NOT do: re-implement any of the six trigger rules
 * (Journal Balance, Equity Change Rule, Two-Check Rule, Atomic Reversal,
 * Immutability, Reference Number Assignment). The one input-level check
 * below (validateLines) is defense-in-depth for a cheap, obviously-local
 * mistake (unbalanced input) — it exists to fail fast with a clear message,
 * never as a substitute for Trigger 1, which remains the actual authority
 * and will reject an unbalanced entry regardless of whether this check
 * somehow passed something bad.
 *
 * Phase 1B: composes its own atomic writes through JournalUnitOfWork
 * rather than opening a Prisma transaction directly — same SERIALIZABLE
 * isolation, same transaction boundary, same atomicity guarantee as
 * before this repository extraction, just behind an interface this
 * service (or a test) can substitute.
 */
export class JournalPostingServiceImpl implements JournalPostingService {
  constructor(
    private readonly unitOfWork: JournalUnitOfWork = journalUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async post(input: PostJournalEntryInput): Promise<JournalEntryWithLines> {
    validateLines(input.lines);

    let entry: JournalEntryWithLines;
    try {
      entry = await this.unitOfWork.runSerializable((ctx) =>
        this.postWithinTransaction(ctx, input),
      );
    } catch (error) {
      throw rethrowKnownOrMapDatabaseError(error);
    }

    // POST-COMMIT ONLY: the transaction above has resolved before any
    // event exists — a rejected/rolled-back posting emits nothing, ever.
    this.publishPosted(entry);
    return entry;
  }

  /** Best-effort event emission — a publishing problem must never surface
   * into the financial operation that already committed successfully. */
  private publishPosted(entry: JournalEntryWithLines): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
          entryType: entry.entryType,
          createdByFounderId: entry.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('reference-number.assigned', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
        }),
      );

      const equityFounderIds = [
        ...new Set(entry.lines.flatMap((line) => (line.founderId ? [line.founderId] : []))),
      ];
      if (equityFounderIds.length > 0) {
        this.events.publish(
          createEvent('equity.changed', { founderIds: equityFounderIds, entryId: entry.id }),
        );
      }
    } catch {
      // Deliberately swallowed: the bus itself already isolates subscriber
      // failures; this guards against a bug in event CONSTRUCTION.
    }
  }

  /**
   * Part of the public JournalPostingService interface (widened
   * 2026-07-23 for Client Due Service's atomic Receipt recording — see
   * that interface method's own doc comment). reverse() below still uses
   * this internally for its own composed write (original + linked
   * allocation reversal, BR-26); the caller always owns opening the
   * transaction and owns its own post-commit event publishing, exactly as
   * before.
   */
  async postWithinTransaction(
    ctx: JournalWriteContext,
    input: PostJournalEntryInput,
  ): Promise<JournalEntryWithLines> {
    validateLines(input.lines);

    const entry = await ctx.journalRepository.create({
      id: generateId(),
      entryType: input.entryType,
      entryDate: input.entryDate ?? new Date(),
      createdByFounderId: input.createdByFounderId,
      reason: input.reason,
      reversalOfEntryId: input.reversalOfEntryId,
      sourceEntryId: input.sourceEntryId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      isAdjusting: input.isAdjusting,
      isClosing: input.isClosing,
    });

    // Performance review (2026-07-16): deliberately sequential, not
    // createMany() or Promise.all(). Considered both and rejected them:
    //   - createMany() doesn't return the created rows, so getting back
    //     exact DB-stored values (esp. createdAt's server default) would
    //     need a follow-up findMany() with an ORDER BY — and lines from
    //     the same createMany batch can share an identical millisecond
    //     timestamp (Timestamptz(3)), making that order ambiguous. A
    //     journal entry's line order is not cosmetic (Architecture's own
    //     worked examples list debit before credit); introducing even a
    //     narrow chance of scrambling it is not worth the round-trip this
    //     would save, especially since Architecture Audit F30 already
    //     concluded throughput isn't a real concern at Phase 1A's scale.
    //   - Promise.all() would run the per-row INSERTs concurrently, which
    //     is safe for read loops (see Balance Engine / Report Service) but
    //     not obviously so here: it would remove the guarantee that lines
    //     insert in a fixed, predictable sequence, for a case where "we
    //     control the exact order" is a simpler invariant to reason about
    //     than "concurrent inserts happen to preserve order in practice."
    // Sequential + individual .create() calls is the version that is
    // trivially, obviously correct — the right trade-off here, financial
    // correctness over speed.
    const lines = [];
    for (const line of input.lines) {
      lines.push(
        await ctx.journalLineRepository.create({
          id: generateId(),
          journalEntryId: entry.id,
          accountId: line.accountId,
          debit: line.debit ?? 0,
          credit: line.credit ?? 0,
          moneyAccountId: line.moneyAccountId,
          founderId: line.founderId,
        }),
      );
    }

    return { ...entry, lines };
  }

  async reverse(input: ReverseJournalEntryInput): Promise<ReversalResult> {
    let result: ReversalResult;
    try {
      result = await this.unitOfWork.runSerializable((ctx) =>
        this.reverseWithinTransaction(ctx, input),
      );
    } catch (error) {
      throw rethrowKnownOrMapDatabaseError(error);
    }

    // POST-COMMIT ONLY — same rule as post().
    try {
      this.events.publish(
        createEvent('journal.reversed', {
          originalEntryId: input.originalEntryId,
          reversalEntryId: result.reversalOfOriginal.id,
          allocationReversalEntryId: result.reversalOfAllocation?.id ?? null,
          createdByFounderId: input.createdByFounderId,
        }),
      );

      const equityFounderIds = [
        ...new Set(
          [
            ...result.reversalOfOriginal.lines,
            ...(result.reversalOfAllocation?.lines ?? []),
          ].flatMap((line) => (line.founderId ? [line.founderId] : [])),
        ),
      ];
      if (equityFounderIds.length > 0) {
        this.events.publish(
          createEvent('equity.changed', {
            founderIds: equityFounderIds,
            entryId: result.reversalOfOriginal.id,
          }),
        );
      }
    } catch {
      // Same best-effort rule as publishPosted.
    }

    return result;
  }

  async reverseWithinTransaction(
    ctx: JournalWriteContext,
    input: ReverseJournalEntryInput,
  ): Promise<ReversalResult> {
    const original = await ctx.journalRepository.findById(input.originalEntryId);
    if (!original) {
      throw new ValidationError(
        `We could not find the record you asked to correct (${input.originalEntryId}). ` +
          'It may have been removed since this screen loaded. Refresh and try again.',
      );
    }
    if (original.entryType === 'REVERSAL') {
      throw new ValidationError(
        'This record is already a correction, and a correction cannot itself be corrected. ' +
          'Correct the original record instead.',
        { rule: 'BR-02' },
      );
    }
    if (original.sourceEntryId) {
      throw new ValidationError(
        'This record is part of how the month-end profit split was worked out, so it cannot ' +
          'be corrected on its own. Correct the sale or cost it came from — the profit split ' +
          'is corrected with it automatically.',
        { rule: 'BR-26' },
      );
    }

    const reversalOfOriginal = await this.postWithinTransaction(ctx, {
      entryType: 'REVERSAL',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      reason: input.reason,
      reversalOfEntryId: original.id,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      // INHERITED, never caller-supplied. The reversal of a closing entry
      // is itself a closing entry, and the reversal of an adjusting entry
      // is itself an adjusting entry — an undoing carries the same nature
      // as the thing undone. This is also load-bearing rather than
      // cosmetic: Trigger 10 seals a CLOSING period against everything
      // except these two flags, so a reversal that dropped them could not
      // post at all, and TR-CLO-02's "reopening reverses the closing
      // entries" would be impossible from any code path.
      isAdjusting: original.isAdjusting,
      isClosing: original.isClosing,
      lines: negateLines(original.lines),
    });

    // BR-26 / Trigger 4: if the original entry triggered a Profit/Loss
    // Allocation sweep, that sweep must also be reversed in this SAME
    // transaction, or the deferred atomic-reversal trigger rejects the
    // insert above at commit time.
    const linkedAllocation = await ctx.journalRepository.findFirstBySourceEntryId(original.id);

    let reversalOfAllocation: JournalEntryWithLines | undefined;
    if (linkedAllocation) {
      reversalOfAllocation = await this.postWithinTransaction(ctx, {
        entryType: 'REVERSAL',
        entryDate: input.entryDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Atomic reversal of linked allocation ${linkedAllocation.referenceNumber} (BR-26)`,
        reversalOfEntryId: linkedAllocation.id,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        // Same inheritance rule as the reversal above.
        isAdjusting: linkedAllocation.isAdjusting,
        isClosing: linkedAllocation.isClosing,
        lines: negateLines(linkedAllocation.lines),
      });
    }

    return { reversalOfOriginal, reversalOfAllocation };
  }
}

/** Only a raw, un-typed error (Postgres/Prisma) should ever go through
 * mapDatabaseError's message-sniffing — an already-typed AppError (e.g. the
 * BR-02/sourceEntryId ValidationErrors thrown by reverseWithinTransaction
 * before any database write) must pass through unchanged, or its correct
 * type and message get discarded in favor of a generic "unrecognized"
 * error. */
export function rethrowKnownOrMapDatabaseError(error: unknown): never {
  if (error instanceof AppError) {
    throw error;
  }
  throw mapDatabaseError(error);
}

/** Reversing a line means swapping its debit and credit at the same
 * amount — the exact negation of its balance impact, never a separate
 * "reverse amount" calculation. Exported for direct, DB-independent unit
 * testing (see journal-posting.service.pure.test.ts). */
export function negateLines(
  lines: {
    accountId: string;
    debit: Prisma.Decimal;
    credit: Prisma.Decimal;
    moneyAccountId: string | null;
    founderId: string | null;
  }[],
): JournalLineInput[] {
  return lines.map((line) => ({
    accountId: line.accountId,
    debit: line.credit,
    credit: line.debit,
    moneyAccountId: line.moneyAccountId ?? undefined,
    founderId: line.founderId ?? undefined,
  }));
}

/** Exported for direct, DB-independent unit testing (see
 * journal-posting.service.pure.test.ts) — the DB trigger (BR-01) remains
 * the actual authority; this is only ever defense-in-depth. */
export function validateLines(lines: JournalLineInput[]): void {
  // The CONDITION is `=== 0` and the MESSAGE states the rule as "at least
  // two", and the two deliberately do not match yet.
  //
  // TRD §5.1 V-01 is "at least two lines" — one line is not a record of
  // anything, because a record says where money came from AND where it went.
  // The gap is latent rather than live: a single line cannot balance, so the
  // check below rejects every one-line entry a paragraph later, and the DB's
  // deferred balance trigger (BR-01) would reject it again. So no one-line
  // entry has ever been accepted.
  //
  // The condition is left at `=== 0` on purpose — a database-level
  // minimum-two-lines trigger is a separate, queued workstream, and the
  // service check is meant to mirror the trigger rather than lead it.
  // Tightening it here first would leave two half-fixes disagreeing about
  // which layer enforces V-01. The message is corrected now because the
  // wrong one actively misleads the next person to read it.
  if (lines.length === 0) {
    throw new ValidationError(
      'This record is empty. Every record needs at least two lines — one for where the money ' +
        'came from and one for where it went.',
      { rule: 'V-01' },
    );
  }

  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);

  for (const [index, line] of lines.entries()) {
    const debit = new Prisma.Decimal(line.debit ?? 0);
    const credit = new Prisma.Decimal(line.credit ?? 0);
    // 1-based: the user counts the lines on their screen from one, and the
    // number is only in the message so they can find the row.
    const lineNumber = index + 1;

    if (debit.isNegative() || credit.isNegative()) {
      throw new ValidationError(
        `Line ${lineNumber}: an amount cannot be negative. Put the amount on the other side ` +
          'instead.',
      );
    }
    if (debit.greaterThan(0) && credit.greaterThan(0)) {
      throw new ValidationError(
        `Line ${lineNumber}: put the amount on one side only, not on both.`,
      );
    }
    if (debit.equals(0) && credit.equals(0)) {
      throw new ValidationError(
        `Line ${lineNumber}: enter an amount on one side. A line of zero records nothing — ` +
          'leave it out instead.',
      );
    }

    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
  }

  if (!totalDebit.equals(totalCredit)) {
    // Defense in depth only — DB Trigger 1 (BR-01) is the actual authority
    // and would reject this too if this check were ever bypassed or wrong.
    const difference = totalDebit.minus(totalCredit).abs();
    throw new ValidationError(
      `The two sides of this record do not match: ${formatTaka(totalDebit.toFixed(2))} on one ` +
        `side and ${formatTaka(totalCredit.toFixed(2))} on the other, ` +
        `${formatTaka(difference.toFixed(2))} apart. Both sides have to come to the same ` +
        'total before it can be saved.',
      { rule: 'BR-01' },
    );
  }
}

export const journalPostingService = new JournalPostingServiceImpl();
