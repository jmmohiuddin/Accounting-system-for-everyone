import type { LedgerLineDto } from '@nfos/shared';

/**
 * CSV export for a ledger (FR-53).
 *
 * ── What makes an export a LEDGER rather than a list of entries ────────
 *
 * The opening balance, the running-balance column and the closing balance.
 * A file with only the postings in it is a filtered journal: a reader
 * cannot tell what the account started at, cannot check any figure in it
 * against a statement, and cannot reproduce the balance the screen showed
 * them. All three are therefore rows or columns in the file, not captions
 * that were dropped on the way out.
 *
 * ── Nothing here computes ──────────────────────────────────────────────
 *
 * Every cell is a string the API already produced (A6). In particular the
 * running balance is exported as the backend's figure for that row, never
 * re-accumulated down the export — if the file and the screen ever
 * disagreed, the reader would have no way to know which was wrong.
 *
 * ── Values, not display strings ────────────────────────────────────────
 *
 * Money is exported plain and signed — `-2150.00`, never `(2,150.00)`. The
 * parentheses convention (N-03) is a decision about paper and screen; a
 * spreadsheet reads a bracketed figure as text, and an export a
 * spreadsheet cannot add up is not an export. Same reasoning, and the same
 * choice, as `statement-csv.ts`.
 *
 * ── The Row column, which is not decoration ────────────────────────────
 *
 * On screen the opening row is shaded, the totals sit under a double rule
 * and the closing balance is bold. In a file they are six columns of text
 * that look exactly like every posting, and a reader who selects the
 * Balance column and sums it gets a number that means nothing. Naming each
 * row's kind is what prevents that — the same job `Level` does in a
 * statement export.
 */

/** One account's ledger, in the shape both the per-account report and one
 * section of the General Ledger already have. */
export interface LedgerCsvSection {
  accountCode: string;
  accountName: string;
  openingBalance: string;
  lines: readonly LedgerLineDto[];
  totalDebits: string;
  totalCredits: string;
  closingBalance: string;
}

export interface LedgerCsvOptions {
  /**
   * §2.1 / DD-01: an account code may never reach a Simple-mode reader,
   * and §13.3 is explicit that an export is part of the interface. Pass
   * the same flag the screen rendered with, so the file carries exactly
   * what the screen it came from carried.
   */
  showAccountCodes: boolean;
  /** True for the General Ledger, whose rows span several accounts and are
   * meaningless without one naming each. */
  includeAccountColumn?: boolean;
  /**
   * Trailing prose rows — the reconciliation verdict, the period, and the
   * fact that a filter was applied. A verdict is a sentence, so there is
   * no column it belongs in; and a filtered export that does not say it is
   * filtered reads as a complete ledger that happens not to reconcile.
   */
  notes?: readonly string[];
}

export interface LedgerCsv {
  headers: string[];
  rows: string[][];
}

const ROW_OPENING = 'Opening';
const ROW_ENTRY = 'Entry';
const ROW_TOTAL = 'Total';
const ROW_CLOSING = 'Closing';
const ROW_NOTE = 'Note';

/** The counter-account cell, spelled out in full — a file has room that a
 * table column does not, so a split names every account rather than only
 * counting them. */
export function counterAccountCsvCell(line: LedgerLineDto, showAccountCodes: boolean): string {
  if (line.counterAccounts.length === 0) return line.counterAccountSummary;
  const names = line.counterAccounts.map((counter) =>
    showAccountCodes ? `${counter.accountCode} ${counter.accountName}` : counter.accountName,
  );
  return line.isSplit ? `${line.counterAccountSummary}: ${names.join('; ')}` : names[0]!;
}

export function ledgerCsv(
  sections: readonly LedgerCsvSection[],
  options: LedgerCsvOptions,
): LedgerCsv {
  const includeAccount = options.includeAccountColumn ?? false;
  const includeCodes = options.showAccountCodes;

  const headers = [
    ...(includeAccount ? ['Account'] : []),
    ...(includeAccount && includeCodes ? ['Code'] : []),
    'Date',
    'Reference',
    'Row',
    'Other side of the entry',
    'Debit',
    'Credit',
    'Balance',
  ];

  const rows: string[][] = [];

  const emit = (
    section: LedgerCsvSection,
    cells: [
      date: string,
      reference: string,
      kind: string,
      counter: string,
      debit: string,
      credit: string,
      balance: string,
    ],
  ) => {
    rows.push([
      ...(includeAccount ? [section.accountName] : []),
      ...(includeAccount && includeCodes ? [section.accountCode] : []),
      ...cells,
    ]);
  };

  for (const section of sections) {
    emit(section, ['', '', ROW_OPENING, 'Balance brought forward', '', '', section.openingBalance]);

    for (const line of section.lines) {
      emit(section, [
        line.entryDate,
        line.referenceNumber,
        ROW_ENTRY,
        counterAccountCsvCell(line, includeCodes),
        line.debit,
        line.credit,
        line.runningBalance,
      ]);
    }

    // Two rows rather than one: a column total and a balance are different
    // kinds of number, and putting them on one line invites a reader to
    // treat the balance as the sum of the two columns beside it.
    emit(section, [
      '',
      '',
      ROW_TOTAL,
      'Movements in this period',
      section.totalDebits,
      section.totalCredits,
      '',
    ]);
    emit(section, ['', '', ROW_CLOSING, 'Balance carried forward', '', '', section.closingBalance]);
  }

  for (const note of options.notes ?? []) {
    rows.push([
      ...(includeAccount ? [''] : []),
      ...(includeAccount && includeCodes ? [''] : []),
      '',
      '',
      ROW_NOTE,
      note,
      // Empty, never zero: a note has no figure, and a zero here would be
      // picked up by anyone who selected a money column and summed it.
      '',
      '',
      '',
    ]);
  }

  return { headers, rows };
}
