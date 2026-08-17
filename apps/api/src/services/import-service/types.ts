import type { ImportWriteContext } from '../../repositories/import-unit-of-work/types.js';

// ─────────────────────────────────────────────────────────────────────────
// CSV import (FR-200, PRD §33)
//
// "Import: chart of accounts, customers, vendors, products, opening
// balances, historical transactions — CSV with header auto-detection,
// column mapping preview, validation with per-row errors, and dry-run
// before commit."
//
// And the design constraint, which is the part that decides the shape of
// everything below: "import must be forgiving and must never half-commit."
// ─────────────────────────────────────────────────────────────────────────

/**
 * What a file can be an import OF.
 *
 * FR-200 names six. Five are here. `products` is ABSENT, by name, in
 * `UNSUPPORTED_KINDS` below rather than silently missing — there is no
 * Product model in this build and no inventory engine to give one meaning,
 * so an importer that offered it would accept a file and have nowhere to
 * put it. The same rule the Accountant Pack follows: never claim to carry a
 * document for an engine that does not exist.
 */
export type ImportKind =
  'CHART_OF_ACCOUNTS' | 'CLIENTS' | 'VENDORS' | 'OPENING_BALANCES' | 'TRANSACTIONS';

export const IMPORT_KINDS: readonly ImportKind[] = [
  'CHART_OF_ACCOUNTS',
  'CLIENTS',
  'VENDORS',
  'OPENING_BALANCES',
  'TRANSACTIONS',
];

/**
 * The provenance every journal entry the importer posts carries, as
 * `sourceType`, with the import run's id as `sourceId`.
 *
 * ── Why "a CSV import" is the honest answer and not a placeholder ──────
 *
 * `sourceType` is PROVENANCE, not classification — `JournalEntry.sourceType`'s
 * own comment says so, and names "a migration batch" among the producers the
 * column exists for. An import batch is exactly that. Every consumer that
 * switches on it is asking "what produced this entry?", and "the founder
 * imported a file" is a complete answer.
 *
 * ── What it must NOT be, and the second reason is silent ───────────────
 *
 * It is tempting to stamp an imported row with what it resembles — an
 * imported sale as `INVOICE`, an imported collection as `RECEIPT` — so every
 * engine treats it like the real thing. That is wrong twice:
 *
 *   1. The importer does not KNOW. A transactions file is a journal —
 *      reference, date, category, debit, credit — and carries no column
 *      saying which of those a row is. Reading an entry type from the file
 *      was considered and rejected in `kinds/transactions.ts`: the types
 *      carry posting rules, and picking one from a spelling in a spreadsheet
 *      would be choosing those rules on the user's behalf.
 *   2. `INVOICE` is a RECOGNITION to the cash-basis lens, which REMOVES it
 *      and expects a matching `RECEIPT` to add the amount back against the
 *      recognition's own accounts. An imported row has no receipt anywhere
 *      in this system — the settlement, if it happened, happened in the
 *      software the file came out of. The revenue would be removed and never
 *      added back, and a cash-basis report would silently LOSE it. Retaining
 *      it is not a compromise between two treatments; it is the only one
 *      that is true of what the row actually is.
 *
 * `import-write-path.test.ts` pins `LEDGER_WRITING_KINDS` against this, so a
 * future import that genuinely does create invoices or receipts fails a test
 * and forces the decision, rather than inheriting a treatment that was only
 * ever right for the kinds that existed when it was written.
 */
export const IMPORT_SOURCE_TYPE = 'IMPORT';

/**
 * The import kinds that write to the LEDGER, as opposed to creating rows in
 * a register.
 *
 * Only these carry `IMPORT_SOURCE_TYPE`, and only these have a cash-basis
 * treatment to be right or wrong about — a customer is not a transaction and
 * appears on no report of income.
 */
export const LEDGER_WRITING_KINDS: readonly ImportKind[] = ['OPENING_BALANCES', 'TRANSACTIONS'];

/** Named, with the reason, rather than omitted — see `ImportKind`. */
export const UNSUPPORTED_KINDS: readonly { kind: string; reason: string }[] = [
  {
    kind: 'PRODUCTS',
    reason:
      'This build has no products and no stock valuation behind them, so there is nothing for a ' +
      'product file to become. Importing one would store a list nothing in the system reads. ' +
      'The file will still be here when stock arrives.',
  },
];

// ── Columns and mapping (FR-200's "header auto-detection, column mapping
//    preview") ──────────────────────────────────────────────────────────

/**
 * One column an import kind understands.
 *
 * `aliases` is what makes auto-detection work on a file exported by
 * somebody else's software: the same column is `Account Code`, `code`,
 * `acct_no` or `Account #` depending on where it came from, and a founder
 * who has to map every column by hand on every import will map one of them
 * wrong.
 */
export interface ColumnSpec {
  /** The importer's own name for this column. */
  field: string;
  /** What it means, in the reader's language — shown beside the mapping. */
  label: string;
  required: boolean;
  /** Header spellings this column is recognised by, in addition to `field`
   * and `label`. Matched case- and punctuation-insensitively. */
  aliases: readonly string[];
}

/** `field` → the header in the uploaded file it reads from. A null value
 * means "this column is not present in the file", which is an error for a
 * required field and fine for an optional one. */
export type ColumnMapping = Record<string, string | null>;

/**
 * FR-200's mapping PREVIEW — what the importer guessed, what it could not
 * guess, and the first few rows as the mapping would read them.
 *
 * The preview is a read. It parses nothing into the database, validates no
 * business rule, and is safe to call on a file the user has not decided to
 * import.
 */
export interface ColumnMappingPreview {
  kind: ImportKind;
  /** Every header found in the file, in file order. */
  fileHeaders: readonly string[];
  columns: readonly ColumnSpec[];
  /** The auto-detected mapping. The user may correct any of it and pass the
   * corrected version back to the dry-run. */
  detected: ColumnMapping;
  /** Required columns auto-detection could not find a header for. Not an
   * error at preview time — the user is being shown this precisely so they
   * can supply them. */
  unmatchedRequired: readonly string[];
  /** Headers in the file that no column claimed. Reported so a user can see
   * that a column they expected to be used is not being used; extra columns
   * are otherwise ignored, which is the forgiving behaviour §33 asks for. */
  unusedHeaders: readonly string[];
  /** The first rows, as the mapping reads them — the point of a preview
   * being that a mapping is far easier to check against data than against
   * its own field names. */
  sampleRows: readonly Record<string, string>[];
  /** Total data rows in the file, excluding the header. */
  rowCount: number;
}

// ── Per-row findings (FR-200's "validation with per-row errors") ────────

/**
 * ERROR blocks the import; WARNING does not.
 *
 * The distinction is §33's "forgiving" in one field. A row whose optional
 * phone number is malformed should not stop a two-hundred-row import — it
 * should be imported, with the phone number dropped and the user told. A
 * row whose date falls in a locked period must stop it, because there is no
 * version of that row the system is allowed to write.
 */
export type RowIssueSeverity = 'ERROR' | 'WARNING';

export interface RowIssue {
  /** 1-based, counting the header as row 1 — so it matches what the user
   * sees in their spreadsheet, which is the only numbering that helps them
   * find the row. */
  rowNumber: number;
  severity: RowIssueSeverity;
  /** The importer field the issue is about, where it is about one. */
  field: string | null;
  /** What is wrong and what to do about it, in one sentence. */
  message: string;
}

/** One row as the importer understands it, for the dry-run to show. Values
 * are already normalised — trimmed, dates parsed and re-rendered, amounts
 * to two decimal places — so the user sees what WILL be written rather than
 * what they typed. */
export interface PlannedRow {
  rowNumber: number;
  /** What this row would do: create something new, or attach to something
   * that already exists. */
  action: 'CREATE' | 'SKIP';
  /** One line describing the row, in the reader's language. */
  summary: string;
  /** The normalised field values, for a table. */
  values: Record<string, string>;
}

/**
 * The result of validating a file — FR-200's dry-run, and the thing a
 * commit applies.
 *
 * `blocked` is the whole verdict: an import with any ERROR is refused
 * entirely, never partially. There is no "import the good rows" mode, and
 * that is deliberate — a user who imports 180 of 200 rows now owns the job
 * of finding the other 20 in a file they have already half-used, which is
 * harder than fixing the file and importing it once.
 */
export interface ImportPlan {
  kind: ImportKind;
  /** SHA-256 of the file's bytes. Recorded on the audit event so an import
   * can be tied to the exact file that produced it (§33). */
  contentHash: string;
  fileName: string;
  mapping: ColumnMapping;
  rowCount: number;
  rows: readonly PlannedRow[];
  issues: readonly RowIssue[];
  errorCount: number;
  warningCount: number;
  /** True when `errorCount > 0`. Nothing may be applied from a blocked
   * plan; `commit` refuses one rather than filtering it. */
  blocked: boolean;
  /** What the import would do, stated as a sentence rather than left for
   * the reader to infer from a row count (A6). */
  verdict: string;
}

/** What a committed import did. */
export interface ImportResult extends ImportPlan {
  importRunId: string;
  /** How many rows were actually written. Equal to the number of CREATE
   * rows in the plan — asserted, not assumed; see `import.service.ts`. */
  createdCount: number;
  /** Set for the kinds that post to the ledger. Every entry the import
   * posted carries `sourceType: 'IMPORT'` and this id as its `sourceId`,
   * which is the existing TR-TXN-04 mechanism for "several entries produced
   * by one action, reversible together" (§33's "reversible as a unit"). */
  journalEntryIds: readonly string[];
}

// ── Inputs ──────────────────────────────────────────────────────────────

export interface ImportFileInput {
  kind: ImportKind;
  fileName: string;
  csvContent: string;
  /** Omitted means "use what auto-detection found" — the ordinary path for
   * a file that came out of another accounting system with sane headers.
   * Supplied means the user corrected the preview. */
  mapping?: ColumnMapping;
}

export interface ImportCommitInput extends ImportFileInput {
  createdByFounderId: string;
}

// ── The per-kind contract ───────────────────────────────────────────────

/**
 * One import kind's knowledge, in the two halves that must never drift:
 * what a valid row is, and what writing one does.
 *
 * ── The structural point of this interface ─────────────────────────────
 *
 * PRD §33 requires a dry-run and an atomic commit. The failure mode a
 * dry-run has, in every system that has one, is that it and the commit
 * validate DIFFERENTLY — the dry-run passes and the commit throws, and the
 * user is told their file was fine by the same system that then refused it.
 *
 * `validate` is the only validation there is. `apply` does not re-check and
 * is not allowed to reject: it takes rows `validate` has already passed and
 * writes them. A rule that lives in `apply` is a rule the dry-run cannot
 * see, so `apply` has none. See `import.service.ts` for how the commit path
 * is prevented from skipping `validate`.
 */
export interface ImportKindHandler<TRow> {
  kind: ImportKind;
  columns: readonly ColumnSpec[];
  /** One line, shown above the mapping, saying what this kind's file is. */
  description: string;

  /**
   * Shape and format only, and PURE — no database, no clock, no ids. It
   * turns one raw row into either a typed row or the issues that stopped
   * it, and it is the half of validation that can be exhaustively tested
   * without a database.
   */
  parseRow(raw: Record<string, string>, rowNumber: number): { row?: TRow; issues: RowIssue[] };

  /**
   * Everything that needs the books: does this code already exist, does
   * this date fall in a locked period, does this entry balance.
   *
   * Takes the write context, so at commit time it runs inside the very
   * transaction that will do the writing — see `ImportWriteContext`.
   */
  validate(rows: readonly TRow[], ctx: ImportWriteContext): Promise<RowIssue[]>;

  /** How each row reads in the dry-run's table. Pure. */
  describe(row: TRow): PlannedRow;

  /**
   * Write. Called only with rows that passed `validate`, only inside a
   * transaction, and never for a blocked plan.
   */
  apply(
    rows: readonly TRow[],
    ctx: ImportWriteContext,
    context: ApplyContext,
  ): Promise<ApplyOutcome>;
}

export interface ApplyContext {
  createdByFounderId: string;
  /** Stamped on every journal entry the import posts, as `sourceId`
   * alongside `sourceType: 'IMPORT'`. */
  importRunId: string;
}

export interface ApplyOutcome {
  createdCount: number;
  journalEntryIds: string[];
}

export interface ImportService {
  /** FR-200's mapping preview. Reads the file, guesses the columns, shows
   * the first rows through the guess. Writes nothing. */
  preview(input: ImportFileInput): ColumnMappingPreview;
  /** FR-200's dry-run: the whole file validated, every row's issues
   * reported, nothing written. */
  dryRun(input: ImportFileInput): Promise<ImportPlan>;
  /** The atomic commit. Re-validates inside the write transaction and
   * refuses the whole file if anything is wrong. */
  commit(input: ImportCommitInput): Promise<ImportResult>;
}
