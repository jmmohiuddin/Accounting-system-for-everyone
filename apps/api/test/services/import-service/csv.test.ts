import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/errors/AppError.js';
import {
  detectMapping,
  hashContent,
  parseAmount,
  parseCsv,
  parseDate,
  readRow,
  unmatchedRequired,
  unusedHeaders,
} from '../../../src/services/import-service/csv.js';
import type { ColumnSpec } from '../../../src/services/import-service/types.js';

/**
 * The file-shaped half of the importer, tested without a database.
 *
 * Everything here is pure by construction, which is the point of the split:
 * header detection and cell parsing are where a real exported CSV goes
 * wrong, and they can be exercised exhaustively in milliseconds and without
 * a single account existing.
 */

const COLUMNS: readonly ColumnSpec[] = [
  { field: 'code', label: 'Code', required: true, aliases: ['account code', 'acct no'] },
  { field: 'name', label: 'Name', required: true, aliases: ['account name'] },
  { field: 'notes', label: 'Notes', required: false, aliases: ['remarks'] },
];

describe('parseCsv', () => {
  it('numbers rows the way the user sees them, counting the header as row 1', () => {
    const file = parseCsv('Code,Name\n1100,Bank\n1200,Receivables\n');
    // The first data row is row 2 in a spreadsheet, and a row number that
    // did not match the spreadsheet would send the user to the wrong line.
    expect(file.rows.map((row) => row.rowNumber)).toEqual([2, 3]);
    expect(file.rows[0]!.values).toEqual({ Code: '1100', Name: 'Bank' });
  });

  it('strips the byte-order mark Excel writes, so the first column still matches', () => {
    // "Save as CSV UTF-8" in Excel prefixes the file with a BOM. Left in
    // place it becomes part of the first header's NAME, so the first column
    // silently matches nothing — which reads as a mapping bug rather than
    // as an encoding one, and is the single commonest way a correct file
    // appears to have a wrong first column.
    const file = parseCsv('﻿Code,Name\n1100,Bank\n');
    expect(file.headers).toEqual(['Code', 'Name']);
    expect(detectMapping(file.headers, COLUMNS).code).toBe('Code');
  });

  it('trims headers and values, because a trailing space is not a different code', () => {
    const file = parseCsv('  Code , Name \n 1100 , Bank \n');
    expect(file.headers).toEqual(['Code', 'Name']);
    expect(file.rows[0]!.values).toEqual({ Code: '1100', Name: 'Bank' });
  });

  it('skips blank lines rather than importing them as empty rows', () => {
    const file = parseCsv('Code,Name\n1100,Bank\n\n\n1200,Receivables\n\n');
    expect(file.rows).toHaveLength(2);
  });

  it('keeps a ragged row so per-row validation can report it with a row number', () => {
    // A short row is a row with a missing cell — a per-row fault the user
    // can find and fix. Dropping it would be a silent half-import of the
    // file, one layer earlier than usual.
    const file = parseCsv('Code,Name,Notes\n1100,Bank\n');
    expect(file.rows).toHaveLength(1);
    expect(file.rows[0]!.values.Notes ?? '').toBe('');
  });

  it('refuses a file with no column names at all', () => {
    expect(() => parseCsv('')).toThrow(ValidationError);
    expect(() => parseCsv('\n\n')).toThrow(/no column names were found/);
  });

  it('accepts a one-column file rather than calling it unreadable', () => {
    // A single-column CSV has no delimiter to detect, and the CSV parser
    // says so. It is still a perfectly good file — and the useful answer
    // for it is the missing-columns one the importer gives a moment later
    // ("this file has no Name column"), not "this is not a CSV", which
    // sends the founder to re-export a file that was fine.
    const file = parseCsv('Code\n1100\n1200\n');
    expect(file.headers).toEqual(['Code']);
    expect(file.rows).toHaveLength(2);
    expect(unmatchedRequired(COLUMNS, detectMapping(file.headers, COLUMNS))).toEqual(['name']);
  });

  it('hashes the bytes, so the same file hashes the same and one byte changes it', () => {
    expect(hashContent('Code,Name\n1100,Bank\n')).toBe(hashContent('Code,Name\n1100,Bank\n'));
    expect(hashContent('Code,Name\n1100,Bank\n')).not.toBe(hashContent('Code,Name\n1100,bank\n'));
  });
});

describe('detectMapping', () => {
  it('matches on letters and digits alone, so punctuation and case do not matter', () => {
    const mapping = detectMapping(['ACCOUNT-CODE', 'account_name'], COLUMNS);
    expect(mapping.code).toBe('ACCOUNT-CODE');
    expect(mapping.name).toBe('account_name');
  });

  it('matches a column by its own field name and by its label', () => {
    expect(detectMapping(['code', 'Name'], COLUMNS)).toMatchObject({
      code: 'code',
      name: 'Name',
    });
  });

  it('does NOT match a near miss — an unmapped column is far safer than a wrong one', () => {
    // "Credit Limit" is not the "credit" column, and an importer that read
    // it as one would produce a file that validates, imports, and is wrong
    // in the ledger. The user resolves an empty box in five seconds and may
    // never find the other.
    const mapping = detectMapping(['Account Codes', 'Named'], COLUMNS);
    expect(mapping.code).toBeNull();
    expect(mapping.name).toBeNull();
  });

  it('leaves an optional column unmapped rather than guessing', () => {
    const mapping = detectMapping(['Code', 'Name'], COLUMNS);
    expect(mapping.notes).toBeNull();
    expect(unmatchedRequired(COLUMNS, mapping)).toEqual([]);
  });

  it('names the required columns it could not find', () => {
    const mapping = detectMapping(['Name'], COLUMNS);
    expect(unmatchedRequired(COLUMNS, mapping)).toEqual(['code']);
  });

  it('never claims one header for two columns', () => {
    // Both `code` and `name` would match a header called "account"; the
    // first column to ask keeps it and the second stays unmapped, rather
    // than two fields silently reading the same cell.
    const columns: ColumnSpec[] = [
      { field: 'code', label: 'Code', required: true, aliases: ['account'] },
      { field: 'name', label: 'Name', required: true, aliases: ['account'] },
    ];
    const mapping = detectMapping(['account'], columns);
    expect(mapping.code).toBe('account');
    expect(mapping.name).toBeNull();
  });

  it('reports headers nothing claimed, and ignores them rather than refusing', () => {
    const mapping = detectMapping(['Code', 'Name', 'Legacy Ref', 'Imported By'], COLUMNS);
    expect(unusedHeaders(['Code', 'Name', 'Legacy Ref', 'Imported By'], mapping)).toEqual([
      'Legacy Ref',
      'Imported By',
    ]);
  });
});

describe('readRow', () => {
  it("reads a row into the importer's own field names", () => {
    const mapping = detectMapping(['acct no', 'Account Name'], COLUMNS);
    expect(readRow({ 'acct no': '1100', 'Account Name': 'Bank' }, COLUMNS, mapping)).toEqual({
      code: '1100',
      name: 'Bank',
      notes: '',
    });
  });

  it('reads an unmapped column as blank, not as missing', () => {
    // Absent and empty mean the same thing in a spreadsheet — deleting a
    // value leaves a cell that is present and empty — so every handler can
    // treat them identically instead of each deciding for itself.
    const mapping = detectMapping(['Code', 'Name'], COLUMNS);
    expect(readRow({ Code: '1100', Name: 'Bank' }, COLUMNS, mapping).notes).toBe('');
  });
});

describe('parseDate', () => {
  it('reads an ISO calendar date at midnight UTC', () => {
    const parsed = parseDate('2027-08-15', 2, 'date');
    expect(parsed.issue).toBeUndefined();
    expect(parsed.date!.toISOString()).toBe('2027-08-15T00:00:00.000Z');
  });

  it('refuses an ambiguous format rather than guessing between the two readings', () => {
    // 03/04 is the third of April to half the world and the fourth of March
    // to the other half. A guess is right half the time and silently
    // mis-dates every entry the rest of the time — including across a
    // period boundary, where it changes which month a figure lands in.
    const parsed = parseDate('03/04/2027', 2, 'date');
    expect(parsed.date).toBeUndefined();
    expect(parsed.issue!.message).toMatch(/YYYY-MM-DD/);
  });

  it('refuses a date that is written correctly and does not exist', () => {
    expect(parseDate('2027-02-30', 2, 'date').issue!.message).toMatch(/is not one/);
  });

  it('reports an empty cell as its own fault', () => {
    expect(parseDate('', 2, 'date').issue!.message).toMatch(/required/);
  });
});

describe('parseAmount', () => {
  it('reads a plain amount as a Decimal', () => {
    expect(parseAmount('1250.00', 2, 'debit').amount!.toFixed(2)).toBe('1250.00');
  });

  it('reads the three things a real exported file actually contains', () => {
    expect(parseAmount('৳ 1,25,000.50', 2, 'debit').amount!.toFixed(2)).toBe('125000.50');
    expect(parseAmount('1,250', 2, 'debit').amount!.toFixed(2)).toBe('1250.00');
    // Brackets are the accounting convention for a negative, and are
    // unambiguous — unlike a date format.
    expect(parseAmount('(500.00)', 2, 'debit').amount!.toFixed(2)).toBe('-500.00');
  });

  it("refuses more than two decimal places rather than rounding the user's figure", () => {
    // Money is held to the paisa. Rounding silently would change the amount
    // the user typed, on a screen that is telling them what will be written.
    expect(parseAmount('100.005', 2, 'debit').issue!.message).toMatch(/two decimal places/);
  });

  it('refuses anything that is not a number', () => {
    expect(parseAmount('n/a', 2, 'debit').issue!.message).toMatch(/is not an amount/);
    expect(parseAmount('12.3.4', 2, 'debit').issue!.message).toMatch(/is not an amount/);
  });

  it('treats a blank as zero only where the column allows it', () => {
    expect(parseAmount('', 2, 'debit', { allowBlank: true }).amount!.toFixed(2)).toBe('0.00');
    expect(parseAmount('', 2, 'debit').issue!.message).toMatch(/required/);
  });
});
