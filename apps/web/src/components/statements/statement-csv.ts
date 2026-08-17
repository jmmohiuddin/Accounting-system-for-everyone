import type { StatementRow } from './statement-table.js';

/**
 * CSV export for a statement (FR-157 / FR-202), built from the SAME
 * `StatementRow[]` the table renders.
 *
 * ── Why it takes the rows rather than the DTO ───────────────────────────
 *
 * Because the alternative is a second traversal of the same report, and a
 * second traversal is how an export and a screen come to disagree — a line
 * added to the statement and not to the exporter, a total the file computes
 * for itself. The rows have already been assembled once, in the reader's
 * own vocabulary (`labelFor`), and this reuses that work. It performs no
 * arithmetic: every cell below is a string that existed before the function
 * ran (principle A6).
 *
 * ── Values, not display strings ─────────────────────────────────────────
 *
 * A figure is exported as `value` — plain, signed, unbracketed — not as
 * `display`. The parentheses convention is a PRESENTATION decision about
 * paper and screen (RS-11 / GAC-11); a spreadsheet reads `(4290.00)` as
 * text and `-4290.00` as a number, and an export that a spreadsheet cannot
 * add up is not an export. The variance column is already signed on screen
 * for the same reason (N-03a).
 *
 * ── The Level column, which is not decoration ───────────────────────────
 *
 * A statement interleaves lines with subtotals and totals. On screen a rule
 * and a weight say which is which; in a CSV they look identical, and a
 * reader who selects the amount column and sums it gets roughly double the
 * right answer. Naming each row's level is what stops that.
 *
 * ── Why money is always the RIGHTMOST block ─────────────────────────────
 *
 * On screen the extra column (the Trial Balance's account type) sits after
 * the money columns, because a reader scans left to right and the figures
 * are what they came for. In a file the opposite is true: the one thing a
 * reader does with a CSV is select the numeric columns and sum them, and a
 * text column wedged between Debit and Credit is what stops that being a
 * single drag. So the file puts every text column first and keeps the money
 * contiguous at the right edge.
 */

export interface StatementCsvColumns {
  /** FIGURE MODE: the current-period column's header — a date or a period. */
  amountLabel?: string;
  comparativeLabel?: string | null;
  varianceLabel?: string;
  /** PLAIN MODE: one column per label, values from `row.moneyValues`. */
  moneyColumnLabels?: readonly string[];
  /**
   * §2.1: an account code may never reach a Simple-mode reader, and an
   * export is part of the interface — §13.3 says so explicitly ("including
   * … PDF exports"). Pass `showAccountCodes` from `useStatementMode()`, so
   * the file carries exactly what the screen it came from carried.
   */
  includeAccountCodes?: boolean;
  /**
   * A non-money column carried from `row.extra` — the Trial Balance's
   * account type. Placed BEFORE the money columns rather than after them as
   * on screen; see the note about the rightmost block above.
   */
  extraLabel?: string | null;
  /**
   * Trailing prose rows, each spanning the file's text columns with its
   * money cells left empty.
   *
   * This exists because FR-60 requires a trial balance to state its totals
   * AND its balanced verdict, and a verdict is a sentence rather than a
   * figure — there is no column it belongs in. The same mechanism carries
   * the fact that a list was filtered, which is the difference between a
   * partial export and a complete one and is otherwise invisible in a file.
   *
   * They are appended after the data rows and marked `Note` in the Level
   * column, so the same rule that stops a reader summing lines and totals
   * together also keeps prose out of the arithmetic.
   */
  notes?: readonly string[];
}

export interface StatementCsv {
  headers: string[];
  rows: string[][];
}

const LEVEL_LABEL: Record<StatementRow['kind'], string> = {
  section: 'Section',
  line: 'Line',
  subtotal: 'Subtotal',
  total: 'Total',
};

/** The Level of a trailing prose row — see `notes` above. Deliberately not a
 * member of `StatementRowKind`: nothing on screen is a note row, and adding
 * one to the table's own vocabulary would invite it. */
const NOTE_LEVEL = 'Note';

export function statementCsv(
  rows: readonly StatementRow[],
  columns: StatementCsvColumns,
): StatementCsv {
  // Only where the mode permits a code AND the statement actually has one:
  // the Statement of Retained Earnings names movements, not accounts, and a
  // column of empty strings is noise in a file someone has to read.
  const includeCodes =
    (columns.includeAccountCodes ?? false) && rows.some((row) => Boolean(row.accountCode));
  const moneyHeaders = columns.moneyColumnLabels
    ? [...columns.moneyColumnLabels]
    : [
        columns.amountLabel ?? 'Amount',
        ...(columns.comparativeLabel
          ? [columns.comparativeLabel, columns.varianceLabel ?? 'Change']
          : []),
      ];

  const includeExtra = Boolean(columns.extraLabel);
  const headers = [
    'Section',
    ...(includeCodes ? ['Code'] : []),
    'Line',
    'Level',
    ...(includeExtra ? [columns.extraLabel as string] : []),
    ...moneyHeaders,
  ];

  const out: string[][] = [];
  // A section header governs the rows beneath it (the same relationship
  // `scope="colgroup"` states in the table), so it becomes a column on
  // every row rather than a row of its own that a filter would strip.
  let section = '';

  for (const row of rows) {
    if (row.kind === 'section') {
      section = row.label;
      continue;
    }

    const money = columns.moneyColumnLabels
      ? columns.moneyColumnLabels.map((_, index) => row.moneyValues?.[index] ?? '')
      : [
          row.figure?.value ?? '',
          ...(columns.comparativeLabel
            ? [row.figure?.comparativeValue ?? '', row.figure?.variance ?? '']
            : []),
        ];

    out.push([
      section,
      ...(includeCodes ? [row.accountCode ?? ''] : []),
      row.label,
      LEVEL_LABEL[row.kind],
      ...(includeExtra ? [row.extra ?? ''] : []),
      ...money,
    ]);
  }

  for (const note of columns.notes ?? []) {
    out.push([
      '',
      ...(includeCodes ? [''] : []),
      note,
      NOTE_LEVEL,
      ...(includeExtra ? [''] : []),
      // Empty, never zero: a note has no figure, and a zero here would be
      // picked up by anyone who selected the column and summed it.
      ...moneyHeaders.map(() => ''),
    ]);
  }

  return { headers, rows: out };
}
