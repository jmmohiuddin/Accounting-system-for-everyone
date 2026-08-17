import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { TAccountDto } from '@nfos/shared';
import { TAccount } from './t-account.js';

/**
 * FR-51 — the T-account.
 *
 * Every figure this component draws is the API's, so what these tests
 * assert is that the FORM is right: the correct side for each row, the two
 * columns ruled off at the same total, and the balancing figure on the
 * short side. A test that recomputed any of it here would be asserting the
 * component's arithmetic, and the component is not allowed to have any.
 */

/**
 *        Dr | 1100 Cash at Bank |            Cr
 *   Balance b/d     10,000.00 | Rent         3,000.00
 *   Trade Payables   2,000.00 | Split — 2      1,150.00
 *                             | Balance c/d  7,850.00
 *                  ──────────   ──────────
 *                   12,000.00    12,000.00
 */
function tAccount(overrides: Partial<TAccountDto> = {}): TAccountDto {
  return {
    accountId: 'a1',
    accountCode: '1100',
    accountName: 'Cash at Bank',
    accountType: 'ASSET',
    normalBalance: 'DEBIT',
    debits: [
      {
        label: 'Balance b/d',
        amount: '10000.00',
        entryId: null,
        entryDate: null,
        referenceNumber: null,
      },
      {
        label: 'Trade Payables',
        amount: '2000.00',
        entryId: 'e3',
        entryDate: '2026-09-20T00:00:00.000Z',
        referenceNumber: 'JE-2026-000003',
      },
    ],
    credits: [
      {
        label: 'Rent',
        amount: '3000.00',
        entryId: 'e1',
        entryDate: '2026-09-05T00:00:00.000Z',
        referenceNumber: 'JE-2026-000001',
      },
      {
        label: 'Split — 2 accounts',
        amount: '1150.00',
        entryId: 'e2',
        entryDate: '2026-09-12T00:00:00.000Z',
        referenceNumber: 'JE-2026-000002',
      },
      {
        label: 'Balance c/d',
        amount: '7850.00',
        entryId: null,
        entryDate: null,
        referenceNumber: null,
      },
    ],
    debitTotal: '12000.00',
    creditTotal: '12000.00',
    balancingSide: 'CREDIT',
    balancingAmount: '7850.00',
    closingSide: 'DEBIT',
    closingAmount: '7850.00',
    verdict:
      'Cash at Bank closes with a debit balance of 7850.00, carried down on the credit side. ' +
      'That is the normal side for this account.',
    ...overrides,
  };
}

function renderTAccount(dto: TAccountDto = tAccount(), showAccountCodes = true) {
  return render(
    <MemoryRouter>
      <TAccount tAccount={dto} showAccountCodes={showAccountCodes} />
    </MemoryRouter>,
  );
}

describe('TAccount', () => {
  it('puts debits on the left column and credits on the right, in the order given', () => {
    const { container } = renderTAccount();
    const rows = container.querySelectorAll('tbody tr');

    // Four columns per row — label, amount, label, amount — so the two
    // halves stay aligned with each other, which is the entire point of
    // the shape.
    const firstRow = within(rows[0] as HTMLElement).getAllByRole('cell');
    expect(firstRow[0]).toHaveTextContent('Balance b/d');
    expect(firstRow[1]).toHaveTextContent('10,000.00');
    expect(firstRow[2]).toHaveTextContent('Rent');
    expect(firstRow[3]).toHaveTextContent('3,000.00');
  });

  it('rules both columns off at the same total', () => {
    renderTAccount();
    const totals = screen.getAllByRole('rowheader', { name: 'Total' });
    expect(totals).toHaveLength(2);
    // Equal because the balancing figure is already inside one of them —
    // that equality is what a ruled-off T-account asserts.
    expect(screen.getAllByText('12,000.00')).toHaveLength(2);
  });

  it('shows the carried-down balance on the short side', () => {
    const { container } = renderTAccount();
    const lastRow = container.querySelectorAll('tbody tr')[2] as HTMLElement;
    const cells = within(lastRow).getAllByRole('cell');

    // The debit side has run out of rows, so its two cells are empty and
    // the carried-down figure sits in the credit half.
    expect(cells[0]).toHaveTextContent('');
    expect(cells[2]).toHaveTextContent('Balance c/d');
    expect(cells[3]).toHaveTextContent('7,850.00');
  });

  it('states in words which side the account closed on, and whether that is normal', () => {
    renderTAccount();
    expect(screen.getByText(/closes with a debit balance/)).toBeInTheDocument();
    expect(screen.getByText(/normal side for this account/)).toBeInTheDocument();
  });

  it('says outright when a balance is on the OPPOSITE side from normal', () => {
    renderTAccount(
      tAccount({
        balancingSide: 'DEBIT',
        closingSide: 'CREDIT',
        verdict:
          'Cash at Bank closes with a credit balance of 1150.00, carried down on the debit ' +
          'side. That is the OPPOSITE of the normal side for this account.',
      }),
    );
    expect(screen.getByText(/OPPOSITE of the normal side/)).toBeInTheDocument();
  });

  it('links each posting to its entry, and never links the balance rows', () => {
    renderTAccount();
    expect(screen.getByRole('link', { name: /JE-2026-000001/ })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
    // "Balance b/d" and "Balance c/d" are figures, not postings — there is
    // no entry behind either, so neither may pretend to have one.
    expect(screen.getByText('Balance b/d').closest('a')).toBeNull();
    expect(screen.getByText('Balance c/d').closest('a')).toBeNull();
  });

  it('omits the account code where the mode forbids it (§2.1)', () => {
    renderTAccount(tAccount(), false);
    expect(screen.getByText('Cash at Bank')).toBeInTheDocument();
    expect(screen.queryByText(/1100/)).toBeNull();
  });

  it('says there is nothing to draw rather than drawing an empty T', () => {
    renderTAccount(
      tAccount({
        debits: [],
        credits: [],
        debitTotal: '0.00',
        creditTotal: '0.00',
        balancingSide: null,
        closingSide: null,
        balancingAmount: '0.00',
        closingAmount: '0.00',
        verdict: 'Cash at Bank closes at zero — the two sides are equal.',
      }),
    );
    expect(screen.getByText(/nothing to draw/)).toBeInTheDocument();
  });
});
