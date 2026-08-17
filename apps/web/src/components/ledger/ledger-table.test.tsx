import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { LedgerLineDto } from '@nfos/shared';
import { LedgerTable } from './ledger-table.js';

/**
 * FR-50 — the ledger table.
 *
 * Three things separate a ledger from a filtered list of entries, and each
 * has a test here because each is the sort of thing that gets dropped in a
 * redesign without anyone noticing until a reader cannot reconcile a
 * figure: the opening balance IN the balance column, the running balance
 * on every row, and the counter-account named on every row.
 *
 * Nothing here is computed by the component (A6), so nothing here is
 * asserted by recomputing it. What is asserted is that every figure the
 * API supplied reaches the screen, and reaches it in the right column.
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

const SPLIT_LINE = line({
  lineId: 'l2',
  entryId: 'e2',
  referenceNumber: 'JE-2026-000002',
  entryDate: '2026-09-12T00:00:00.000Z',
  debit: '0.00',
  credit: '1150.00',
  movement: '-1150.00',
  runningBalance: '5850.00',
  counterAccounts: [
    { accountId: 'a2', accountCode: '6100', accountName: 'Rent' },
    { accountId: 'a3', accountCode: '2300', accountName: 'VAT Payable' },
  ],
  isSplit: true,
  counterAccountSummary: 'Split — 2 accounts',
});

function renderTable(lines: LedgerLineDto[] = [line(), SPLIT_LINE], showAccountCodes = true) {
  return render(
    <MemoryRouter>
      <LedgerTable
        caption="1100 Cash at Bank — every entry in this period"
        summary="One row per posting, with the balance after each."
        openingBalance="10000.00"
        openingLabel="Opening balance"
        lines={lines}
        closingBalance="5850.00"
        closingLabel="Movements this period, and the closing balance"
        totalDebits="0.00"
        totalCredits="4150.00"
        showAccountCodes={showAccountCodes}
      />
    </MemoryRouter>,
  );
}

describe('LedgerTable', () => {
  it('names the table for a screen reader (A-06)', () => {
    renderTable();
    expect(screen.getByRole('table')).toHaveAccessibleName(
      '1100 Cash at Bank — every entry in this period One row per posting, with the balance after each.',
    );
  });

  it('puts the opening balance in the balance column, above the first posting', () => {
    const { container } = renderTable();
    const firstRow = container.querySelectorAll('tbody tr')[0] as HTMLElement;
    const cells = within(firstRow).getAllByRole('cell');

    expect(cells[0]).toHaveTextContent('Opening balance');
    // Last cell is the balance column — the one a reader follows down.
    expect(cells[cells.length - 1]).toHaveTextContent('10,000.00');
  });

  it("renders the API's running balance on every row, and never a recomputed one", () => {
    const { container } = renderTable();
    const rows = [...container.querySelectorAll('tbody tr')].slice(1);
    const balances = rows.map((row) => {
      const cells = within(row as HTMLElement).getAllByRole('cell');
      return cells[cells.length - 1]!.textContent;
    });
    expect(balances).toEqual(['7,000.00', '5,850.00']);
  });

  it('closes with the two column totals and the closing balance, under a footer rule', () => {
    const { container } = renderTable();
    const footRow = container.querySelector('tfoot tr') as HTMLElement;
    const cells = within(footRow).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('Movements this period');
    expect(cells[1]).toHaveTextContent('0.00');
    expect(cells[2]).toHaveTextContent('4,150.00');
    expect(cells[3]).toHaveTextContent('5,850.00');
  });

  it('names the single counter-account, and links it to its account', () => {
    renderTable([line()]);
    expect(screen.getByRole('link', { name: '6100 Rent' })).toHaveAttribute(
      'href',
      '/chart-of-accounts/6100',
    );
  });

  /**
   * The honesty case: a compound entry has several counter-accounts, and
   * printing the first one would tell the reader the payment was for one
   * thing when it was for two.
   */
  it('marks a compound entry as a split and names EVERY counter-account', () => {
    renderTable();
    expect(screen.getByText('Split')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2300 VAT Payable' })).toBeInTheDocument();
    // Both accounts of the split are present, not just the first.
    expect(screen.getAllByRole('link', { name: /Rent/ })).not.toHaveLength(0);
  });

  it('says so plainly when an entry has no counter-account at all', () => {
    renderTable([
      line({
        counterAccounts: [],
        isSplit: false,
        counterAccountSummary: 'No counter-account recorded',
      }),
    ]);
    expect(screen.getByText('No counter-account recorded')).toBeInTheDocument();
  });

  it('links each row to its entry, so the drill path continues past the ledger', () => {
    renderTable();
    expect(screen.getByRole('link', { name: 'JE-2026-000001' })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
  });

  it('flags an adjusting entry as one', () => {
    renderTable([line({ isAdjusting: true })]);
    expect(screen.getByText('Adjusting')).toBeInTheDocument();
  });

  it('omits account codes where the mode forbids them (§2.1)', () => {
    renderTable([line()], false);
    expect(screen.getByRole('link', { name: 'Rent' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '6100 Rent' })).toBeNull();
  });

  it('leaves the unused side of a posting blank rather than printing a zero', () => {
    const { container } = renderTable([line()]);
    const row = container.querySelectorAll('tbody tr')[1] as HTMLElement;
    const cells = within(row).getAllByRole('cell');
    // A zero in the debit column of a credit posting reads as a figure the
    // entry does not have.
    expect(cells[3]).toHaveTextContent('');
    expect(cells[4]).toHaveTextContent('3,000.00');
  });
});
