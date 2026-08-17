import { describe, expect, it } from 'vitest';
import type { LedgerLineDto } from '@nfos/shared';
import { toCsv } from '@/lib/csv-export.js';
import { counterAccountCsvCell, ledgerCsv, type LedgerCsvSection } from './ledger-csv.js';

/**
 * FR-53 — the ledger export.
 *
 * The requirement is explicit that the file must carry the opening
 * balance, the running-balance column and the closing balance, so each of
 * those has a test of its own: a file missing any of them is a filtered
 * journal, and a reader could neither reproduce the balance the screen
 * showed them nor tie any figure back to a statement.
 */

function line(overrides: Partial<LedgerLineDto> = {}): LedgerLineDto {
  return {
    lineId: 'l1',
    entryId: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryDate: '2026-09-05T00:00:00.000Z',
    entryType: 'EXPENSE',
    reason: null,
    sourceType: null,
    sourceId: null,
    isAdjusting: false,
    isClosing: false,
    debit: '0.00',
    credit: '3000.00',
    movement: '-3000.00',
    runningBalance: '7000.00',
    counterAccounts: [{ accountId: 'a2', accountCode: '6100', accountName: 'Rent' }],
    isSplit: false,
    counterAccountSummary: 'Rent',
    ...overrides,
  };
}

function section(overrides: Partial<LedgerCsvSection> = {}): LedgerCsvSection {
  return {
    accountCode: '1100',
    accountName: 'Cash at Bank',
    openingBalance: '10000.00',
    lines: [line()],
    totalDebits: '0.00',
    totalCredits: '3000.00',
    closingBalance: '7000.00',
    ...overrides,
  };
}

const BALANCE = -1;

describe('ledgerCsv', () => {
  it('carries the opening balance, the running balance and the closing balance', () => {
    const { headers, rows } = ledgerCsv([section()], { showAccountCodes: true });

    expect(headers).toEqual([
      'Date',
      'Reference',
      'Row',
      'Other side of the entry',
      'Debit',
      'Credit',
      'Balance',
    ]);

    const opening = rows.find((row) => row[2] === 'Opening')!;
    const entry = rows.find((row) => row[2] === 'Entry')!;
    const closing = rows.find((row) => row[2] === 'Closing')!;

    expect(opening.at(BALANCE)).toBe('10000.00');
    expect(entry.at(BALANCE)).toBe('7000.00');
    expect(closing.at(BALANCE)).toBe('7000.00');
  });

  /**
   * On screen the opening row is shaded and the totals sit under a double
   * rule. In a file they look like every other row, and a reader who
   * selects the Balance column and sums it gets a meaningless number — the
   * Row column is what prevents that.
   */
  it('names each row’s kind, so a reader cannot sum postings and balances together', () => {
    const { rows } = ledgerCsv([section()], { showAccountCodes: true });
    expect(rows.map((row) => row[2])).toEqual(['Opening', 'Entry', 'Total', 'Closing']);
  });

  it('exports the two period totals on their own row, with no balance beside them', () => {
    const { rows } = ledgerCsv([section()], { showAccountCodes: true });
    const total = rows.find((row) => row[2] === 'Total')!;
    expect(total[4]).toBe('0.00');
    expect(total[5]).toBe('3000.00');
    // Empty, not zero: a column total is not a balance, and a zero here
    // would be summed by anyone selecting the balance column.
    expect(total.at(BALANCE)).toBe('');
  });

  it('exports money plain and signed, never in the screen’s parentheses', () => {
    const { rows } = ledgerCsv([section({ closingBalance: '-1150.00' })], {
      showAccountCodes: true,
    });
    const closing = rows.find((row) => row[2] === 'Closing')!;
    // A spreadsheet reads "(1150.00)" as text and "-1150.00" as a number,
    // and an export a spreadsheet cannot add up is not an export.
    expect(closing.at(BALANCE)).toBe('-1150.00');
  });

  it('names every account behind a split, which the screen has no room for', () => {
    const split = line({
      isSplit: true,
      counterAccountSummary: 'Split — 2 accounts',
      counterAccounts: [
        { accountId: 'a2', accountCode: '6100', accountName: 'Rent' },
        { accountId: 'a3', accountCode: '2300', accountName: 'VAT Payable' },
      ],
    });
    expect(counterAccountCsvCell(split, true)).toBe(
      'Split — 2 accounts: 6100 Rent; 2300 VAT Payable',
    );
    expect(counterAccountCsvCell(split, false)).toBe('Split — 2 accounts: Rent; VAT Payable');
  });

  it('omits account codes from the file where the mode forbids them (§13.3 covers exports)', () => {
    const { headers, rows } = ledgerCsv([section()], {
      showAccountCodes: false,
      includeAccountColumn: true,
    });
    expect(headers).not.toContain('Code');
    expect(rows.every((row) => !row.includes('1100'))).toBe(true);
    expect(rows[0]![0]).toBe('Cash at Bank');
  });

  it('names the account on every row of a multi-account export (FR-52)', () => {
    const { headers, rows } = ledgerCsv(
      [section(), section({ accountCode: '6100', accountName: 'Rent', lines: [] })],
      { showAccountCodes: true, includeAccountColumn: true },
    );
    expect(headers.slice(0, 2)).toEqual(['Account', 'Code']);
    expect(new Set(rows.map((row) => row[0]))).toEqual(new Set(['Cash at Bank', 'Rent']));
  });

  it('appends the verdict as a note, with no figure beside it', () => {
    const { rows } = ledgerCsv([section()], {
      showAccountCodes: true,
      notes: ['Reconciles. Opening plus movements gives the closing balance.'],
    });
    const note = rows.at(-1)!;
    expect(note[2]).toBe('Note');
    expect(note[3]).toContain('Reconciles');
    // Blank, never zero — see the totals test above.
    expect(note.slice(4)).toEqual(['', '', '']);
  });

  it('survives serialization — a note containing a comma stays one cell', () => {
    const { headers, rows } = ledgerCsv([section()], {
      showAccountCodes: true,
      notes: ['Reconciles, so the running balance can be relied on.'],
    });
    const csv = toCsv(headers, rows);
    expect(csv).toContain('"Reconciles, so the running balance can be relied on."');
  });
});
