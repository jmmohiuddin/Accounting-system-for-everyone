import { ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { generateId } from '../../lib/id.js';
import { importUnitOfWork } from '../../repositories/import-unit-of-work/import-unit-of-work.js';
import type {
  ImportUnitOfWork,
  ImportWriteContext,
} from '../../repositories/import-unit-of-work/types.js';
import {
  detectMapping,
  hashContent,
  parseCsv,
  readRow,
  unmatchedRequired,
  unusedHeaders,
} from './csv.js';
import { HANDLERS } from './kinds/index.js';
import type {
  ColumnMappingPreview,
  ImportCommitInput,
  ImportFileInput,
  ImportKind,
  ImportKindHandler,
  ImportPlan,
  ImportResult,
  ImportService,
  PlannedRow,
  RowIssue,
} from './types.js';

/**
 * The CSV importer (FR-200, PRD §33).
 *
 * ── The one structural decision in this file ───────────────────────────
 *
 * §33: "import must be forgiving and must never half-commit", and FR-200
 * requires a dry-run before the commit.
 *
 * A dry-run has exactly one interesting failure mode, and every system that
 * has one eventually finds it: the dry-run and the commit validate
 * DIFFERENTLY. The dry-run passes, the commit throws, and the user has been
 * told their file was fine by the same system that then refused it. It
 * happens because "validate" and "write" are written as two code paths and
 * a rule gets added to one of them.
 *
 * So there is one path here, and it is not a convention — it is the shape
 * of the code:
 *
 *   `plan(ctx, input)`   the whole of validation. Nothing else validates.
 *   `dryRun()`           opens a transaction, calls `plan`, ROLLS BACK.
 *   `commit()`           opens a transaction, calls `plan`, and applies the
 *                        result of that same call.
 *
 * `apply` on a handler takes rows `plan` has already passed and has no
 * power to reject anything. A rule added to an `apply` would be a rule the
 * dry-run cannot see — so `apply` has no rules, and the per-kind interface
 * says so.
 *
 * ── Why the dry-run opens a write transaction and throws it away ───────
 *
 * Because the alternative is validating through a different connection from
 * the one the commit uses, which is a second way for the two to disagree.
 * The rollback is deliberate and is the ONLY thing that stops the dry-run
 * writing: `dryRun` and `commit` reach the identical code with the identical
 * repositories, and differ solely in whether the transaction is allowed to
 * finish.
 *
 * ── And why a commit can still refuse a file a dry-run passed ──────────
 *
 * It can, and that is not a race — it is the correct outcome of one. A user
 * may dry-run at ten o'clock and commit at noon, and a period may have been
 * closed in between. The commit re-validates INSIDE the transaction that
 * would do the writing, so within the commit there is no window at all: the
 * check and the write see one snapshot. If the answer has changed since the
 * dry-run, the whole file is refused and NOTHING is written — the same
 * report, the same row numbers, and no half-commit. A dry-run is a
 * statement about the books as they were, and this is what makes that
 * honest rather than misleading.
 */
export class ImportServiceImpl implements ImportService {
  constructor(
    private readonly unitOfWork: ImportUnitOfWork = importUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  preview(input: ImportFileInput): ColumnMappingPreview {
    const handler = handlerFor(input.kind);
    const file = parseCsv(input.csvContent);
    const mapping = input.mapping ?? detectMapping(file.headers, handler.columns);

    return {
      kind: handler.kind,
      fileHeaders: file.headers,
      columns: handler.columns,
      detected: mapping,
      unmatchedRequired: unmatchedRequired(handler.columns, mapping),
      unusedHeaders: unusedHeaders(file.headers, mapping),
      // Five rows: enough to see whether a column landed on the right data,
      // few enough that the preview is readable on a phone. Read through the
      // mapping rather than raw, because the question a preview answers is
      // "is my mapping right", and raw rows cannot answer it.
      sampleRows: file.rows.slice(0, 5).map((row) => readRow(row.values, handler.columns, mapping)),
      rowCount: file.rows.length,
    };
  }

  async dryRun(input: ImportFileInput): Promise<ImportPlan> {
    const rollback = Symbol('dry-run rollback');
    try {
      return await this.unitOfWork.runSerializable(async (ctx) => {
        const plan = publicPlan(await this.plan(ctx, input));
        // The whole of the dry-run's "dry": throwing is what rolls the
        // transaction back. Everything above this line is byte-for-byte what
        // a commit does, through the same repositories, in the same kind of
        // transaction — the two differ only in whether it is allowed to
        // finish.
        //
        // The plan rides out on the error rather than being returned,
        // because a returned value would COMMIT the transaction it was
        // computed in. A symbol key, so nothing else can mistake this
        // control-flow throw for an error of its own.
        throw Object.assign(new Error('dry run complete'), { [rollback]: plan });
      });
    } catch (error) {
      const plan = (error as Record<symbol, ImportPlan | undefined>)[rollback];
      if (plan) return plan;
      throw error;
    }
  }

  async commit(input: ImportCommitInput): Promise<ImportResult> {
    const importRunId = generateId();

    const result = await this.unitOfWork.runSerializable(async (ctx) => {
      const plan = await this.plan(ctx, input);

      if (plan.blocked) {
        // Refused as a whole, never partially, and never filtered down to
        // the rows that would have worked — see `ImportPlan.blocked`. The
        // plan travels on the error so a caller gets the same per-row report
        // a dry-run would have given rather than a bare message.
        throw new ValidationError(
          `This file cannot be imported: ${plan.errorCount} ` +
            `${plan.errorCount === 1 ? 'row has a problem' : 'rows have problems'} that must be ` +
            'fixed first. Nothing has been imported — your books are exactly as they were.',
          { problem: 'IMPORT_BLOCKED', plan },
        );
      }

      const handler = handlerFor(input.kind);
      const outcome = await handler.apply(plan.typedRows as never[], ctx, {
        createdByFounderId: input.createdByFounderId,
        importRunId,
      });

      // Asserted rather than assumed. A handler that wrote a different
      // number of rows from the number the user was shown has a bug, and the
      // only moment it can be caught is before this transaction commits —
      // afterwards the evidence is a row count nobody recorded.
      const expected = plan.rows.filter((row) => row.action === 'CREATE').length;
      if (outcome.createdCount !== expected) {
        throw new Error(
          `Import wrote ${outcome.createdCount} rows where the plan said ${expected}. Nothing ` +
            'has been committed.',
        );
      }

      return { plan, outcome };
    });

    // Published AFTER the transaction commits, like every other event in
    // this codebase. §33: one event for the whole import, with its row count
    // and the checksum of the file that produced it — so an import can be
    // tied to the exact bytes it came from long after the file is gone.
    this.events.publish(
      createEvent('import.committed', {
        importRunId,
        kind: result.plan.kind,
        fileName: result.plan.fileName,
        contentHash: result.plan.contentHash,
        rowCount: result.plan.rowCount,
        createdCount: result.outcome.createdCount,
        journalEntryCount: result.outcome.journalEntryIds.length,
        importedByFounderId: input.createdByFounderId,
      }),
    );

    return {
      ...publicPlan(result.plan),
      importRunId,
      createdCount: result.outcome.createdCount,
      journalEntryIds: result.outcome.journalEntryIds,
    };
  }

  /**
   * THE validation path. Both `dryRun` and `commit` reach this and nothing
   * else validates anything.
   *
   * Returns the plan the user sees AND the typed rows `apply` will write, so
   * a commit cannot re-derive the rows from the file by a second route and
   * get a different answer from the one it just showed.
   */
  private async plan(
    ctx: ImportWriteContext,
    input: ImportFileInput,
  ): Promise<ImportPlan & { typedRows: readonly unknown[] }> {
    const handler = handlerFor(input.kind);
    const file = parseCsv(input.csvContent);
    const mapping = input.mapping ?? detectMapping(file.headers, handler.columns);

    const missing = unmatchedRequired(handler.columns, mapping);
    if (missing.length > 0) {
      const labels = missing.map(
        (field) => handler.columns.find((column) => column.field === field)?.label ?? field,
      );
      throw new ValidationError(
        `This file is missing ${labels.length === 1 ? 'a column' : 'columns'} the import needs: ` +
          `${labels.join(', ')}. Check the mapping — the column may be there under a name the ` +
          'importer did not recognise, in which case you can point it at the right one.',
        { problem: 'MISSING_COLUMNS', missing },
      );
    }

    if (file.rows.length === 0) {
      throw new ValidationError(
        'This file has a header row and no data. There is nothing to import.',
        { problem: 'NO_ROWS' },
      );
    }

    // ── Half one: shape and format, per row, with no database ──────────
    const issues: RowIssue[] = [];
    const typedRows: unknown[] = [];
    for (const raw of file.rows) {
      const read = readRow(raw.values, handler.columns, mapping);
      const parsed = handler.parseRow(read, raw.rowNumber);
      issues.push(...parsed.issues);
      if (parsed.row !== undefined) typedRows.push(parsed.row);
    }

    // ── Half two: everything that needs the books ─────────────────────
    //
    // Run on the rows that PARSED. A row whose date is unreadable cannot
    // also be told which fiscal period it falls in, and reporting both
    // faults would bury the one the user can act on.
    issues.push(...(await handler.validate(typedRows as never[], ctx)));

    const rows: PlannedRow[] = typedRows.map((row) => handler.describe(row as never));
    const errorCount = issues.filter((item) => item.severity === 'ERROR').length;
    const warningCount = issues.length - errorCount;
    const blocked = errorCount > 0;

    return {
      kind: handler.kind,
      contentHash: hashContent(input.csvContent),
      fileName: input.fileName,
      mapping,
      rowCount: file.rows.length,
      rows,
      issues: issues.sort((a, b) => a.rowNumber - b.rowNumber),
      errorCount,
      warningCount,
      blocked,
      verdict: verdictFor({
        kind: handler.kind,
        rowCount: file.rows.length,
        createCount: rows.filter((row) => row.action === 'CREATE').length,
        errorCount,
        warningCount,
      }),
      typedRows,
    };
  }
}

/**
 * The plan WITHOUT its internal half.
 *
 * `plan()` returns the parsed rows alongside the report, so `commit` writes
 * exactly the rows it just validated rather than re-deriving them from the
 * file by a second route. Those rows are the importer's private working —
 * they hold Decimals and Dates and are not a DTO — so they are dropped
 * before the plan leaves this service rather than travelling on it.
 */
function publicPlan(plan: ImportPlan & { typedRows: readonly unknown[] }): ImportPlan {
  return {
    kind: plan.kind,
    contentHash: plan.contentHash,
    fileName: plan.fileName,
    mapping: plan.mapping,
    rowCount: plan.rowCount,
    rows: plan.rows,
    issues: plan.issues,
    errorCount: plan.errorCount,
    warningCount: plan.warningCount,
    blocked: plan.blocked,
    verdict: plan.verdict,
  };
}

function handlerFor(kind: ImportKind): ImportKindHandler<unknown> {
  const handler = HANDLERS[kind];
  if (!handler) {
    throw new ValidationError(`There is no import for "${kind}".`, { problem: 'UNKNOWN_KIND' });
  }
  return handler as ImportKindHandler<unknown>;
}

/**
 * The verdict, written by the backend and rendered verbatim (A6).
 *
 * It says what WILL happen, not what was found — a count of errors tells a
 * user how much work they have; a sentence tells them whether they can press
 * the button.
 */
function verdictFor(params: {
  kind: ImportKind;
  rowCount: number;
  createCount: number;
  errorCount: number;
  warningCount: number;
}): string {
  const noun = KIND_NOUN[params.kind];
  const warnings =
    params.warningCount === 0
      ? ''
      : ` ${params.warningCount} ${params.warningCount === 1 ? 'row is' : 'rows are'} worth ` +
        'reading before you do.';

  if (params.errorCount > 0) {
    return (
      `Nothing can be imported yet. ${params.errorCount} of the ${params.rowCount} rows ` +
      `${params.errorCount === 1 ? 'has a problem' : 'have problems'} listed below. Fix them in ` +
      'your file and upload it again — the whole file goes in together, or none of it does.' +
      warnings
    );
  }
  return (
    `Ready to import: ${params.createCount} ${noun} from ${params.rowCount} ` +
    `${params.rowCount === 1 ? 'row' : 'rows'}. Nothing has been written yet.${warnings}`
  );
}

const KIND_NOUN: Record<ImportKind, string> = {
  CHART_OF_ACCOUNTS: 'categories',
  CLIENTS: 'customers',
  VENDORS: 'suppliers',
  OPENING_BALANCES: 'opening balances',
  TRANSACTIONS: 'transaction lines',
};

export const importService = new ImportServiceImpl();
