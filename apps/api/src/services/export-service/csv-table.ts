import type { Prisma } from '@prisma/client';
import { toMoneyString } from '../../api-contracts/common.js';

/**
 * The shared shape every document in the Accountant Pack takes, and the
 * two conventions that make a pack of ten CSV files readable as one thing.
 *
 * ── 1. Every document leads with a ROW KIND ────────────────────────────
 *
 * On screen a subtotal is under a rule, a total is under a double rule and
 * a note is prose in a box. In a file all three look exactly like a data
 * row, and a reader who selects a money column and sums it gets roughly
 * double the right answer. Naming each row's kind in its first column is
 * what stops that, and it is the same job the `Level` column does in the
 * statements' own export and the `Row` column does in the ledger's.
 *
 * It also makes the pack machine-readable without a schema per document: a
 * reader filtering `Row = Line` gets the data of any document in the pack,
 * whatever its other columns are.
 *
 * ── 2. Money is plain and signed ───────────────────────────────────────
 *
 * `-2150.00`, never `(2,150.00)` and never `৳ 2,150.00`. The parentheses
 * convention (N-03) and the currency symbol (N-05) are decisions about
 * paper and screen; a spreadsheet reads a bracketed figure as text, and an
 * export a spreadsheet cannot add up is not an export. Same choice, for the
 * same reason, as `statement-csv.ts` and `ledger-csv.ts` on the web side.
 *
 * Nothing in this file computes. `money()` formats a Decimal that already
 * existed; `table()` collects rows a caller already built.
 */

/** The row kinds a pack document may use. Deliberately a closed set: a
 * pack whose documents each invented their own vocabulary for "this is a
 * total" would be no better than no column at all. */
export const ROW = {
  /** An ordinary data row. */
  LINE: 'Line',
  /** A named subtotal within a document. */
  SUBTOTAL: 'Subtotal',
  /** A document's own final figure. */
  TOTAL: 'Total',
  /** A section heading carried as a row, where a document has sections
   * that a `Section` column cannot express. */
  SECTION: 'Section',
  /** Prose: a verdict, a limitation, a note. Never carries a figure. */
  NOTE: 'Note',
  /** A ledger's opening / closing balance rows. */
  OPENING: 'Opening',
  CLOSING: 'Closing',
  /** One entry in a listing of entries. */
  ENTRY: 'Entry',
  /** One check result in the verification report. */
  FINDING: 'Finding',
  /** One aging bucket. */
  BUCKET: 'Bucket',
  /** A contra account netted against the line above it. */
  CONTRA: 'Contra',
  /** One line of the manifest's account of the pack. */
  ITEM: 'Item',
} as const;

export type RowKind = (typeof ROW)[keyof typeof ROW];

/**
 * Accumulates rows for one document, and guarantees every row is exactly
 * as wide as the header.
 *
 * The width check is not defensive padding — it throws. A short row in a
 * CSV does not fail; it silently shifts every value after it into the
 * wrong column, which in a financial export means a figure appearing under
 * a heading it does not belong to. That has to be a build-time crash, not
 * a file someone reads.
 */
export class TableBuilder {
  private readonly collected: string[][] = [];

  constructor(readonly headers: string[]) {}

  push(cells: (string | null | undefined)[]): this {
    if (cells.length !== this.headers.length) {
      throw new Error(
        `Pack document row has ${cells.length} cells but the header has ` +
          `${this.headers.length}. A short row silently shifts every value after it into the ` +
          'wrong column.',
      );
    }
    this.collected.push(cells.map((cell) => cell ?? ''));
    return this;
  }

  get rows(): string[][] {
    return this.collected;
  }

  get rowCount(): number {
    return this.collected.length;
  }
}

/** A money figure as an export writes it: plain, signed, fixed 2dp. */
export function money(value: Prisma.Decimal | null | undefined): string {
  return value === null || value === undefined ? '' : toMoneyString(value);
}

/** A statement figure's current-period amount. The comparative and the
 * variance are deliberately not exported: no pack member is requested with
 * a comparative, so the columns would be empty on every row of every
 * document, and an always-empty column is read as missing data. */
export function figure(value: { amount: Prisma.Decimal } | null | undefined): string {
  return value ? money(value.amount) : '';
}

/** `2026-09-30` — a date as a spreadsheet can sort it. Always UTC: the API
 * builds an as-at date as the END of a UTC day, and rendered in any zone
 * ahead of UTC that instant falls on the next day, which on a financial
 * document is a misstatement rather than a cosmetic slip. */
export function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** `1 September 2026 to 30 September 2026` — a period in prose, for a
 * document's own statement of what it covers. */
export function periodWords(startDate: Date, endDate: Date): string {
  return `${isoDate(startDate)} to ${isoDate(endDate)}`;
}

/** `as at 30 September 2026` — a point-in-time document's coverage. */
export function asAtWords(asOf: Date): string {
  return `as at ${isoDate(asOf)}`;
}

export function boolWord(value: boolean): string {
  return value ? 'Yes' : 'No';
}
