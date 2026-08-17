import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { GeneralLedgerAccountDto, GeneralLedgerDto } from '@nfos/shared';
import { GeneralLedgerPage } from './general-ledger-page.js';

const { getGeneralLedgerMock, downloadCsvMock } = vi.hoisted(() => ({
  getGeneralLedgerMock: vi.fn(),
  downloadCsvMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getGeneralLedger: getGeneralLedgerMock } };
});
vi.mock('@/lib/csv-export.js', async () => {
  const actual = await vi.importActual<typeof import('@/lib/csv-export.js')>('@/lib/csv-export.js');
  return { ...actual, downloadCsv: downloadCsvMock };
});

function account(overrides: Partial<GeneralLedgerAccountDto> = {}): GeneralLedgerAccountDto {
  return {
    accountId: 'a1',
    accountCode: '1100',
    accountName: 'Cash at Bank',
    accountType: 'ASSET',
    normalBalance: 'DEBIT',
    openingBalance: '10000.00',
    lines: [
      {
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
        counterAccounts: [{ accountId: 'a3', accountCode: '2100', accountName: 'Trade Payables' }],
        isSplit: false,
        counterAccountSummary: 'Trade Payables',
      },
      {
        lineId: 'l2',
        entryId: 'e2',
        referenceNumber: 'JE-2026-000002',
        entryDate: '2026-09-12T00:00:00.000Z',
        entryType: 'EXPENSE',
        reason: null,
        sourceType: null,
        sourceId: null,
        isAdjusting: false,
        isClosing: false,
        debit: '0.00',
        credit: '1150.00',
        movement: '-1150.00',
        runningBalance: '5850.00',
        counterAccounts: [
          { accountId: 'a3', accountCode: '2100', accountName: 'Trade Payables' },
          { accountId: 'a4', accountCode: '2300', accountName: 'VAT Payable' },
        ],
        isSplit: true,
        counterAccountSummary: 'Split — 2 accounts',
      },
    ],
    totalDebits: '0.00',
    totalCredits: '4150.00',
    netMovement: '-4150.00',
    closingBalance: '5850.00',
    reconciles: true,
    ...overrides,
  };
}

/** The other side of everything Cash paid out, as one section — so the
 * fixture's two accounts cross-foot against each other exactly as a real
 * period does. */
const RENT = account({
  accountId: 'a2',
  accountCode: '6100',
  accountName: 'Rent',
  accountType: 'EXPENSE',
  openingBalance: '0.00',
  lines: [],
  totalDebits: '4150.00',
  totalCredits: '0.00',
  netMovement: '4150.00',
  closingBalance: '4150.00',
});

function report(overrides: Partial<GeneralLedgerDto> = {}): GeneralLedgerDto {
  return {
    header: {
      statement: 'GENERAL_LEDGER',
      title: 'General Ledger',
      basis: 'ACCRUAL',
      basisNote: 'Accrual basis.',
      periodStart: '2026-09-01T00:00:00.000Z',
      periodEnd: '2026-09-30T23:59:59.999Z',
      generatedAt: '2026-09-30T10:00:00.000Z',
    },
    periodStart: '2026-09-01T00:00:00.000Z',
    periodEnd: '2026-09-30T23:59:59.999Z',
    accounts: [account(), RENT],
    totalDebits: '4150.00',
    totalCredits: '4150.00',
    crossFootDifference: '0.00',
    crossFootAgrees: true,
    crossFootVerdict: 'Cross-foots. Postings in this period total 4150.00 on each side.',
    accountsWithActivity: 2,
    allAccountsReconcile: true,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <GeneralLedgerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('GeneralLedgerPage', () => {
  it('lists one section per account, each linking back to that account', async () => {
    getGeneralLedgerMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('link', { name: '1100 Cash at Bank' })).toHaveAttribute(
        'href',
        '/chart-of-accounts/1100',
      ),
    );
    expect(screen.getByRole('link', { name: '6100 Rent' })).toBeInTheDocument();
  });

  /**
   * Every entry balances by itself (BR-01), so any whole set of them does.
   * That makes this an assertion with real content rather than a
   * decoration: a difference means a line reached the ledger from outside
   * the application.
   */
  it("states the backend's cross-foot verdict, and never re-adds the columns", async () => {
    getGeneralLedgerMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText(/Cross-foots\./)).toBeInTheDocument());
    expect(screen.getByText('Cross-foots')).toBeInTheDocument();
    expect(
      screen.getByText(/Postings this period: ৳ 4,150.00 debit against ৳ 4,150.00 credit/),
    ).toBeInTheDocument();
  });

  it('raises an alert, not a footnote, when the period does not cross-foot', async () => {
    getGeneralLedgerMock.mockResolvedValue(
      report({
        totalDebits: '4150.00',
        totalCredits: '2500.00',
        crossFootDifference: '500.00',
        crossFootAgrees: false,
        crossFootVerdict: 'DOES NOT cross-foot. A difference of 500.00.',
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByText('Does not cross-foot')).toBeInTheDocument();
    expect(screen.getByText(/DOES NOT cross-foot/)).toBeInTheDocument();
  });

  it('flags an account whose own ledger does not reconcile', async () => {
    getGeneralLedgerMock.mockResolvedValue({
      ...report(),
      accounts: [account({ reconciles: false }), RENT],
      allAccountsReconcile: false,
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('Does not reconcile')).toBeInTheDocument());
  });

  it('renders the running balance the API supplied for each posting', async () => {
    getGeneralLedgerMock.mockResolvedValue(report());
    renderPage();

    // The intermediate balance — a figure that exists nowhere else on the
    // page, so it can only have come from the API's own row.
    await waitFor(() => expect(screen.getByText('7,000.00')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'JE-2026-000001' })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
    expect(screen.getByText('Split')).toBeInTheDocument();
  });

  it('narrows by account type through the API, not by hiding rows', async () => {
    getGeneralLedgerMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('link', { name: '6100 Rent' })).toBeInTheDocument(),
    );
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'EXPENSE');

    await waitFor(() =>
      expect(getGeneralLedgerMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'EXPENSE' }),
      ),
    );
  });

  /**
   * A search narrows the LIST, never the totals — the same rule the Trial
   * Balance follows. A total that shrank with the search box would tell a
   * reader the period changed when only their typing did, so the page says
   * outright that it is showing part of the report.
   */
  it('says how much of the report a search is hiding, and leaves the totals alone', async () => {
    getGeneralLedgerMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('link', { name: '6100 Rent' })).toBeInTheDocument(),
    );
    await userEvent.type(screen.getByLabelText('Search'), 'Rent');

    await waitFor(() => expect(screen.getByText(/Showing 1 of 2 accounts/)).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: '1100 Cash at Bank' })).toBeNull();
    // Unchanged: they are the report's own totals for the whole period.
    expect(
      screen.getByText(/Postings this period: ৳ 4,150.00 debit against ৳ 4,150.00 credit/),
    ).toBeInTheDocument();
  });

  it('exports the opening balance, the running balance and the closing balance (FR-53)', async () => {
    getGeneralLedgerMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByRole('button', { name: /Export CSV/ })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: /Export CSV/ }));

    expect(downloadCsvMock).toHaveBeenCalled();
    const [filename, headers, rows] = downloadCsvMock.mock.calls.at(-1)!;
    expect(filename).toBe('general-ledger-2026-09-01-to-2026-09-30.csv');
    expect(headers).toContain('Balance');
    const kinds = new Set((rows as string[][]).map((row) => row[4]));
    expect(kinds).toContain('Opening');
    expect(kinds).toContain('Closing');
    // The verdict travels with the file: a reader working offline has to
    // be able to tell whether the period held together.
    expect(JSON.stringify(rows)).toContain('Cross-foots');
  });

  it('says nothing was posted rather than showing an empty page', async () => {
    getGeneralLedgerMock.mockResolvedValue(report({ accounts: [], accountsWithActivity: 0 }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Nothing was posted in this period')).toBeInTheDocument(),
    );
  });

  it('shows an error alert when the report fails to load', async () => {
    const { ApiError } = await import('@/api');
    getGeneralLedgerMock.mockRejectedValue(
      new ApiError({ error: { code: 'INTERNAL_ERROR', message: 'Boom', requestId: 'r1' } }, 500),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});
