import { describe, expect, it } from 'vitest';
import type { StatementFigureDto } from '@nfos/shared';
import { statementCsv } from './statement-csv.js';
import type { StatementRow } from './statement-table.js';

/**
 * The export is the statement, in another container. What these tests pin
 * is the handful of decisions where a file can be wrong in ways a screen
 * cannot: a total that looks like a line, a parenthesised figure a
 * spreadsheet reads as text, and an account code reaching a reader the
 * screen would never show one to.
 */

function figure(
  value: string,
  comparativeValue: string | null = null,
  variance: string | null = null,
): StatementFigureDto {
  const bracket = (v: string) => (v.startsWith('-') ? `(${v.slice(1)})` : v);
  return {
    value,
    display: bracket(value),
    comparativeValue,
    comparativeDisplay: comparativeValue === null ? null : bracket(comparativeValue),
    variance,
    varianceDisplay: variance === null ? null : bracket(variance),
  };
}

const ROWS: StatementRow[] = [
  { key: 's', kind: 'section', label: 'What you own' },
  {
    key: 'stock',
    kind: 'line',
    label: 'Stock',
    accountCode: '1300',
    figure: figure('712000.00', '685000.00', '27000.00'),
  },
  {
    key: 'depreciation',
    kind: 'line',
    label: 'Written off so far',
    accountCode: '1810',
    indent: true,
    figure: figure('-429000.00', '-380000.00', '-49000.00'),
  },
  { key: 'total', kind: 'total', label: 'Total Assets', figure: figure('2115465.00') },
];

describe('statementCsv', () => {
  it('flattens a section header onto the rows it governs, rather than into a row of its own', () => {
    const csv = statementCsv(ROWS, { amountLabel: '30 Sep 2026', includeAccountCodes: true });

    // A section row would survive a filter or a sort as a stray line with no
    // figures; as a column it stays attached to what it describes.
    expect(csv.rows.map((row) => row[0])).toEqual(['What you own', 'What you own', 'What you own']);
    expect(csv.rows).toHaveLength(3);
  });

  it('exports plain signed values, not the parenthesised display string', () => {
    const csv = statementCsv(ROWS, { amountLabel: '30 Sep 2026' });
    const contra = csv.rows.find((row) => row[1] === 'Written off so far');

    // A spreadsheet reads "(429000.00)" as text and "-429000.00" as a
    // number. The parentheses are a rule about paper (RS-11), not about data.
    expect(contra?.[3]).toBe('-429000.00');
    expect(csv.rows.some((row) => row.some((cell) => cell.includes('(')))).toBe(false);
  });

  it('names each row’s level, so a reader cannot sum lines and totals together', () => {
    const csv = statementCsv(ROWS, { amountLabel: '30 Sep 2026' });

    expect(csv.headers).toContain('Level');
    expect(csv.rows.find((row) => row[1] === 'Total Assets')?.[2]).toBe('Total');
    expect(csv.rows.find((row) => row[1] === 'Stock')?.[2]).toBe('Line');
  });

  it('carries the comparative and the change only when a comparative was asked for', () => {
    const without = statementCsv(ROWS, { amountLabel: '30 Sep 2026' });
    expect(without.headers).toEqual(['Section', 'Line', 'Level', '30 Sep 2026']);

    const with_ = statementCsv(ROWS, {
      amountLabel: '30 Sep 2026',
      comparativeLabel: '30 Jun 2026',
      varianceLabel: 'Change',
    });
    expect(with_.headers).toEqual([
      'Section',
      'Line',
      'Level',
      '30 Sep 2026',
      '30 Jun 2026',
      'Change',
    ]);
    expect(with_.rows.find((row) => row[1] === 'Stock')?.slice(3)).toEqual([
      '712000.00',
      '685000.00',
      '27000.00',
    ]);
  });

  it('§2.1: an account code is in the file only where the mode allows it on screen', () => {
    const accounting = statementCsv(ROWS, {
      amountLabel: '30 Sep 2026',
      includeAccountCodes: true,
    });
    expect(accounting.headers).toContain('Code');
    expect(accounting.rows.find((row) => row[2] === 'Stock')?.[1]).toBe('1300');

    // §13.3 names exports explicitly, and the Tier 1 DOM guard cannot see a
    // downloaded file — so this is the only thing standing between a Simple
    // reader and a column of account codes.
    const simple = statementCsv(ROWS, { amountLabel: '30 Sep 2026', includeAccountCodes: false });
    expect(simple.headers).not.toContain('Code');
    expect(simple.rows.flat()).not.toContain('1300');
  });

  it('drops the code column from a statement that names movements rather than accounts', () => {
    const rows: StatementRow[] = [
      { key: 'a', kind: 'line', label: 'Beginning Retained Earnings', figure: figure('186700.00') },
    ];
    const csv = statementCsv(rows, { amountLabel: 'Q3', includeAccountCodes: true });

    expect(csv.headers).not.toContain('Code');
  });

  it('exports the plain money columns of a Trial Balance-shaped statement', () => {
    const rows: StatementRow[] = [
      {
        key: 'a',
        kind: 'line',
        label: 'Bank Account(s)',
        accountCode: '1100',
        moneyValues: ['500000.00', '0.00'],
      },
      { key: 'total', kind: 'total', label: 'Total', moneyValues: [null, '500000.00'] },
    ];
    const csv = statementCsv(rows, { moneyColumnLabels: ['Debit', 'Credit'] });

    expect(csv.headers).toEqual(['Section', 'Line', 'Level', 'Debit', 'Credit']);
    expect(csv.rows[0]?.slice(3)).toEqual(['500000.00', '0.00']);
    // A cell with no value stays empty — a zero would claim a movement that
    // did not happen.
    expect(csv.rows[1]?.slice(3)).toEqual(['', '500000.00']);
  });

  /**
   * On screen the extra column follows the money; in the file it precedes
   * it. The one thing a reader does with a CSV is select the numeric columns
   * and sum them, and a text column between Debit and Credit turns that
   * single drag into two.
   */
  it('puts the extra text column before the money, so the numeric columns stay contiguous', () => {
    const rows: StatementRow[] = [
      {
        key: 'a',
        kind: 'line',
        label: 'Bank Account(s)',
        accountCode: '1100',
        extra: 'Asset',
        moneyValues: ['500000.00', '0.00'],
      },
    ];
    const csv = statementCsv(rows, { moneyColumnLabels: ['Debit', 'Credit'], extraLabel: 'Type' });

    expect(csv.headers).toEqual(['Section', 'Line', 'Level', 'Type', 'Debit', 'Credit']);
    expect(csv.rows[0]).toEqual(['', 'Bank Account(s)', 'Line', 'Asset', '500000.00', '0.00']);
    expect(csv.headers.slice(-2)).toEqual(['Debit', 'Credit']);
  });

  /**
   * FR-60 requires a trial balance to state whether it balances, and a
   * verdict is a sentence — there is no column it belongs in. Appending it
   * as a note row with empty money cells is what puts it in the file without
   * putting it in the arithmetic.
   */
  it('appends notes as full-width rows marked Note, with empty money cells', () => {
    const rows: StatementRow[] = [
      { key: 'total', kind: 'total', label: 'Total', moneyValues: ['5000.00', '5000.00'] },
    ];
    const csv = statementCsv(rows, {
      moneyColumnLabels: ['Debit', 'Credit'],
      notes: ['Balanced. Total debits equal total credits.'],
    });

    const note = csv.rows.at(-1);
    expect(note?.[2]).toBe('Note');
    expect(note?.[1]).toBe('Balanced. Total debits equal total credits.');
    // Empty, never zero — a zero here is picked up by anyone who selects the
    // column and sums it.
    expect(note?.slice(3)).toEqual(['', '']);
    // And the note comes after the data, never among it.
    expect(csv.rows[0]?.[2]).toBe('Total');
  });

  it('keeps a note row the same width as the data rows in every column combination', () => {
    const rows: StatementRow[] = [
      {
        key: 'a',
        kind: 'line',
        label: 'Bank Account(s)',
        accountCode: '1100',
        extra: 'Asset',
        moneyValues: ['500000.00', '0.00'],
      },
    ];
    const csv = statementCsv(rows, {
      moneyColumnLabels: ['Debit', 'Credit'],
      extraLabel: 'Type',
      includeAccountCodes: true,
      notes: ['Filtered — 1 of 47 accounts are listed above.'],
    });

    // A short row shifts every cell after it into the wrong column when the
    // file is opened, which is a silent way to make a figure wrong.
    for (const row of csv.rows) {
      expect(row).toHaveLength(csv.headers.length);
    }
  });
});
