import { createHash } from 'node:crypto';
import Papa from 'papaparse';
import { Prisma } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import type { ColumnMapping, ColumnSpec, RowIssue } from './types.js';

/**
 * The file-shaped half of the importer: reading a CSV, guessing which of
 * its headers is which, and turning a cell into a date or an amount.
 *
 * Everything here is pure and I/O-free. It knows nothing about accounts,
 * periods or the ledger — which is what lets the whole of header detection
 * and cell parsing be tested exhaustively without a database, and is why
 * the per-kind handlers can be about accounting rather than about commas.
 */

/** A parsed file: its headers in file order, and its data rows keyed by
 * header. Row numbers are 1-based counting the HEADER as row 1, so a
 * reported row number matches what the user sees in their spreadsheet. */
export interface ParsedCsv {
  headers: readonly string[];
  rows: readonly { rowNumber: number; values: Record<string, string> }[];
}

export function hashContent(csvContent: string): string {
  return createHash('sha256').update(csvContent, 'utf8').digest('hex');
}

/**
 * Reads the file, and is forgiving in the three ways a real exported CSV
 * needs (§33: "import must be forgiving").
 *
 * A BOM is stripped: a file saved as "CSV UTF-8" by Excel begins with one,
 * and left in place it becomes part of the first header's name, so the
 * first column silently fails to match anything. That is the single most
 * common reason a correct file appears to have a wrong first column.
 *
 * Empty lines are skipped, and every value is trimmed — a trailing space
 * after an account code is not a different account code.
 *
 * What it is NOT forgiving about is a file it cannot read at all: a parse
 * error is raised rather than absorbed, because a half-read file that
 * imports the rows it managed to understand is the half-commit §33 forbids,
 * arriving one layer earlier than usual.
 */
export function parseCsv(csvContent: string): ParsedCsv {
  const withoutBom = csvContent.replace(/^\uFEFF/, '');
  const result = Papa.parse<Record<string, string>>(withoutBom, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
  });

  // WHETHER THERE ARE HEADERS is the test, not whether Papa was happy.
  //
  // Papa raises `TooFewFields`/`TooManyFields` per offending row, which is a
  // ragged file rather than an unreadable one — those rows are kept and
  // their missing cells read as empty, so per-row validation reports them
  // properly, with a row number.
  //
  // It also raises `Delimiter` whenever it cannot detect a separator, which
  // includes a perfectly legitimate ONE-COLUMN file. Treating that as fatal
  // would tell a founder whose file has a single column that it "could not
  // be read as a CSV", when the true and useful answer is the one the
  // missing-columns check gives a moment later: which columns the import
  // needs and this file does not have. So the delimiter verdict is not used;
  // a file with at least one usable header goes on to be judged on its
  // columns.
  const headers = (result.meta.fields ?? []).filter((header) => header.length > 0);
  if (headers.length === 0) {
    throw new ValidationError(
      'This file could not be read. Its first line has to name the columns, and no column ' +
        'names were found — check that it was saved as comma-separated values rather than as a ' +
        'spreadsheet or a PDF, and that the header row is still there.',
    );
  }

  return {
    headers,
    rows: result.data.map((values, index) => ({
      // +2: the header is row 1, and `index` is 0-based within the data.
      rowNumber: index + 2,
      values: Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key.trim(), (value ?? '').trim()]),
      ),
    })),
  };
}

// ── Header auto-detection (FR-200) ──────────────────────────────────────

/**
 * Two headers are "the same" when they are the same letters and digits.
 *
 * `Account Code`, `account_code`, `ACCOUNT-CODE` and `Account #` all
 * normalise together, which is the point: a founder importing a file
 * exported by somebody else's software should not have to map by hand what
 * is obviously the same column under different punctuation. Anything left
 * ambiguous is reported and mapped by the user, never guessed twice.
 */
function normalise(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Guess a mapping from the file's headers.
 *
 * EXACT matches only, after normalisation — deliberately not fuzzy. A
 * near-match on an accounting column is worse than no match: an importer
 * that quietly reads `Credit Limit` as the `credit` column produces a file
 * that validates, imports, and is wrong in the ledger, where an unmatched
 * column produces a mapping screen with one empty box. The user resolves
 * the second in five seconds and may never find the first.
 *
 * First header wins where a file somehow has two headers that normalise
 * together, and the loser is reported as unused — the alternative is
 * picking arbitrarily between two columns that could hold different data.
 */
export function detectMapping(
  headers: readonly string[],
  columns: readonly ColumnSpec[],
): ColumnMapping {
  const byNormalised = new Map<string, string>();
  for (const header of headers) {
    const key = normalise(header);
    if (!byNormalised.has(key)) byNormalised.set(key, header);
  }

  const mapping: ColumnMapping = {};
  const claimed = new Set<string>();
  for (const column of columns) {
    const candidates = [column.field, column.label, ...column.aliases];
    const found = candidates
      .map((candidate) => byNormalised.get(normalise(candidate)))
      .find((header) => header !== undefined && !claimed.has(header));
    mapping[column.field] = found ?? null;
    if (found) claimed.add(found);
  }
  return mapping;
}

/** The headers no column claimed. Extra columns are ignored rather than
 * rejected — a file exported from another system carries all sorts of
 * things this importer has no use for, and refusing them would make the
 * importer unusable on real files. */
export function unusedHeaders(
  headers: readonly string[],
  mapping: ColumnMapping,
): readonly string[] {
  const used = new Set(
    Object.values(mapping).filter((header): header is string => header !== null),
  );
  return headers.filter((header) => !used.has(header));
}

/** Required columns the mapping has no header for. */
export function unmatchedRequired(
  columns: readonly ColumnSpec[],
  mapping: ColumnMapping,
): readonly string[] {
  return columns.filter((column) => column.required && !mapping[column.field]).map((c) => c.field);
}

/**
 * Reads one row through a mapping, into the importer's own field names.
 *
 * A field the mapping does not cover reads as the empty string rather than
 * as `undefined`, so every per-kind handler can treat "absent" and "blank"
 * identically — they mean the same thing in a spreadsheet, where a user
 * deleting a value leaves a cell that is present and empty.
 */
export function readRow(
  values: Record<string, string>,
  columns: readonly ColumnSpec[],
  mapping: ColumnMapping,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const column of columns) {
    const header = mapping[column.field];
    out[column.field] = header ? (values[header] ?? '') : '';
  }
  return out;
}

// ── Cell parsing ────────────────────────────────────────────────────────

export function issue(
  rowNumber: number,
  field: string | null,
  message: string,
  severity: RowIssue['severity'] = 'ERROR',
): RowIssue {
  return { rowNumber, severity, field, message };
}

/**
 * A calendar date, in the one format the rest of this codebase already
 * uses (`statement-parser.ts` makes the same call for the same reason).
 *
 * YYYY-MM-DD only, and midnight UTC — `entryDate` is a DATE column and
 * every reader in the system compares against UTC midnight, so parsing in
 * local time would move an entry across a period boundary for anyone east
 * of Greenwich. A founder whose file holds another format converts it once
 * in their spreadsheet, and the error below says so rather than guessing
 * between 03/04 as March and as April — a guess that is right half the time
 * and silently mis-dates every entry the other half.
 */
export function parseDate(
  raw: string,
  rowNumber: number,
  field: string,
): { date?: Date; issue?: RowIssue } {
  if (!raw) {
    return { issue: issue(rowNumber, field, 'A date is required, and this cell is empty.') };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return {
      issue: issue(
        rowNumber,
        field,
        `"${raw}" is not a date this importer can read. Dates must be written as YYYY-MM-DD — ` +
          '2027-08-15 for the fifteenth of August. Reformat the column in your spreadsheet and ' +
          'upload it again.',
      ),
    };
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(raw)) {
    return {
      issue: issue(
        rowNumber,
        field,
        `"${raw}" is written like a date but is not one — check the month and the day.`,
      ),
    };
  }
  return { date };
}

/**
 * A monetary amount. Decimal, never float (Architecture §31).
 *
 * Thousands separators and a currency symbol are stripped, and brackets are
 * read as a negative — all three are what a real exported file contains,
 * and all three are unambiguous. Nothing else is guessed.
 */
export function parseAmount(
  raw: string,
  rowNumber: number,
  field: string,
  options: { allowBlank?: boolean } = {},
): { amount?: Prisma.Decimal; issue?: RowIssue } {
  if (!raw) {
    if (options.allowBlank) return { amount: new Prisma.Decimal(0) };
    return { issue: issue(rowNumber, field, 'An amount is required, and this cell is empty.') };
  }

  const bracketed = /^\((.*)\)$/.exec(raw);
  const body = (bracketed ? (bracketed[1] ?? '') : raw)
    .replace(/[৳$£€,\s]/g, '')
    .replace(/^\+/, '');

  if (!/^-?\d+(\.\d+)?$/.test(body)) {
    return {
      issue: issue(
        rowNumber,
        field,
        `"${raw}" is not an amount. Amounts may carry a currency symbol, commas, or brackets ` +
          'for a negative — but not letters or a second decimal point.',
      ),
    };
  }

  let amount = new Prisma.Decimal(body);
  if (bracketed) amount = amount.negated();
  if (amount.decimalPlaces() > 2) {
    return {
      issue: issue(
        rowNumber,
        field,
        `"${raw}" carries more than two decimal places. Money is held to the paisa here, and ` +
          'rounding your figure for you would change it — round it yourself and upload again.',
      ),
    };
  }
  return { amount };
}
