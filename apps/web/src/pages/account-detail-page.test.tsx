import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AccountLedgerDto, AccountSummaryDto, TrialBalanceDto } from '@nfos/shared';
import { AccountDetailPage } from './account-detail-page.js';

const { getAccountByCodeMock, getFounderMock, getTrialBalanceMock, getAccountLedgerMock } =
  vi.hoisted(() => ({
    getAccountByCodeMock: vi.fn(),
    getFounderMock: vi.fn(),
    getTrialBalanceMock: vi.fn(),
    getAccountLedgerMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { getAccountByCode: getAccountByCodeMock },
    foundersApi: { getFounder: getFounderMock },
    reportsApi: { getTrialBalance: getTrialBalanceMock, getAccountLedger: getAccountLedgerMock },
  };
});

function account(overrides: Partial<AccountSummaryDto> = {}): AccountSummaryDto {
  return {
    id: 'a1',
    code: '6200',
    name: 'Tooling & Subscriptions',
    type: 'EXPENSE',
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
    systemRole: null,
    liquidityClass: null,
    incomeStatementClass: null,
    cashFlowClass: null,
    parentAccountId: null,
    isContra: false,
    contraOfAccountId: null,
    isSystem: false,
    normalBalance: 'DEBIT',
    ...overrides,
  };
}

function trialBalance(overrides: Partial<TrialBalanceDto> = {}): TrialBalanceDto {
  return {
    // The statement header, scope, verdict and FR-63 limitations block are
    // all part of the DTO now. None of them is what this page's tests are
    // about, so they default here and each test overrides only its lines.
    header: {
      statement: 'TRIAL_BALANCE',
      title: 'Trial Balance',
      basis: 'ACCRUAL',
      basisNote: 'Prepared on the accrual basis.',
      asOf: '2026-01-01T00:00:00.000Z',
      comparativeAsOf: null,
      periodStart: null,
      periodEnd: null,
      comparativePeriodStart: null,
      comparativePeriodEnd: null,
      generatedAt: '2026-01-01T00:00:00.000Z',
    },
    asOf: '2026-01-01T00:00:00.000Z',
    scope: 'ADJUSTED',
    lines: [],
    totalDebit: '0.00',
    totalCredit: '0.00',
    balanced: true,
    verdict: 'Total debits equal total credits.',
    limitations: { summary: '', cannotCatch: [], whatCatchesThem: '' },
    ...overrides,
  };
}

function renderDetail(code = '6200') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/chart-of-accounts/${code}`]}>
        <Routes>
          <Route path="/chart-of-accounts/:code" element={<AccountDetailPage />} />
          <Route path="/chart-of-accounts" element={<div>Chart of Accounts List Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AccountDetailPage', () => {
  it('renders code, name, type, and status once loaded', async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.getByText('6200')).toBeInTheDocument();
    expect(screen.getByText('Expense')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('shows the Archived status badge for an archived account', async () => {
    getAccountByCodeMock.mockResolvedValue(account({ archivedAt: '2026-01-01T00:00:00.000Z' }));
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Archived')).toBeInTheDocument());
  });

  it("resolves and shows a per-founder account's founder as a badge", async () => {
    getAccountByCodeMock.mockResolvedValue(
      account({
        code: '3100',
        name: "Rafiq's Capital",
        type: 'EQUITY',
        equitySubtype: 'CAPITAL',
        founderId: 'f1',
      }),
    );
    getFounderMock.mockResolvedValue({ id: 'f1', name: 'Rafiq' });
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail('3100');

    await waitFor(() => expect(screen.getByText('Rafiq')).toBeInTheDocument());
    expect(screen.getByText('Capital')).toBeInTheDocument();
  });

  it("shows the backend's own trial-balance debit/credit figures for this account, not a computed value", async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(
      trialBalance({
        lines: [
          {
            accountId: 'a1',
            accountCode: '6200',
            accountName: 'Tooling & Subscriptions',
            type: 'EXPENSE',
            debitBalance: '4500.00',
            creditBalance: '0.00',
            isAbnormal: false,
            abnormalExplanation: null,
          },
        ],
      }),
    );
    renderDetail();

    await waitFor(() => expect(screen.getByText('৳ 4,500.00')).toBeInTheDocument());
    expect(getTrialBalanceMock).toHaveBeenCalled();
  });

  it('shows zero balances when the account has no trial-balance activity', async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.getAllByText('৳ 0.00')).toHaveLength(2);
  });

  it('the "View in Journal" link is pre-filtered to this account by id', async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'View in Journal' })).toHaveAttribute(
      'href',
      '/journal?accountId=a1',
    );
  });

  it('shows an error alert when the account fails to load', async () => {
    const { ApiError } = await import('@/api');
    getAccountByCodeMock.mockRejectedValue(
      new ApiError({ error: { code: 'NOT_FOUND', message: 'Not found', requestId: 'r1' } }, 404),
    );
    renderDetail();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});

/**
 * FR-50 / FR-51 — the two ledger views, and the drill path they complete.
 *
 * This page is where every statement figure lands (`statement-table.tsx`'s
 * `drillTo` points here), and until these tabs existed the path stopped
 * dead: a reader could see what an account's balance IS and nothing about
 * how it got there.
 */
function ledgerReport(overrides: Partial<AccountLedgerDto> = {}): AccountLedgerDto {
  return {
    header: {
      statement: 'ACCOUNT_LEDGER',
      title: 'Tooling & Subscriptions — Ledger',
      basis: 'ACCRUAL',
      basisNote: 'Accrual basis.',
      periodStart: '2026-09-01T00:00:00.000Z',
      periodEnd: '2026-09-30T23:59:59.999Z',
      generatedAt: '2026-09-30T10:00:00.000Z',
    },
    accountId: 'a1',
    accountCode: '6200',
    accountName: 'Tooling & Subscriptions',
    accountType: 'EXPENSE',
    normalBalance: 'DEBIT',
    periodStart: '2026-09-01T00:00:00.000Z',
    periodEnd: '2026-09-30T23:59:59.999Z',
    openingBalance: '1000.00',
    lines: [
      {
        lineId: 'l1',
        entryId: 'e1',
        referenceNumber: 'JE-2026-000001',
        entryDate: '2026-09-05T00:00:00.000Z',
        entryType: 'EXPENSE',
        reason: null,
        sourceType: 'OFFICE_EXPENSE',
        sourceId: 'oe-1',
        isAdjusting: false,
        isClosing: false,
        debit: '3000.00',
        credit: '0.00',
        movement: '3000.00',
        runningBalance: '4000.00',
        counterAccounts: [{ accountId: 'a9', accountCode: '1100', accountName: 'Cash at Bank' }],
        isSplit: false,
        counterAccountSummary: 'Cash at Bank',
      },
    ],
    totalDebits: '3000.00',
    totalCredits: '0.00',
    netMovement: '3000.00',
    closingBalance: '4000.00',
    reconciliation: {
      openingBalance: '1000.00',
      totalDebits: '3000.00',
      totalCredits: '0.00',
      netMovement: '3000.00',
      closingBalance: '4000.00',
      independentClosingBalance: '4000.00',
      difference: '0.00',
      reconciles: true,
      verdict: 'Reconciles. Opening balance of 1000.00 plus movements of 3000.00 gives 4000.00.',
    },
    tAccount: {
      accountId: 'a1',
      accountCode: '6200',
      accountName: 'Tooling & Subscriptions',
      accountType: 'EXPENSE',
      normalBalance: 'DEBIT',
      debits: [
        {
          label: 'Balance b/d',
          amount: '1000.00',
          entryId: null,
          entryDate: null,
          referenceNumber: null,
        },
        {
          label: 'Cash at Bank',
          amount: '3000.00',
          entryId: 'e1',
          entryDate: '2026-09-05T00:00:00.000Z',
          referenceNumber: 'JE-2026-000001',
        },
      ],
      credits: [
        {
          label: 'Balance c/d',
          amount: '4000.00',
          entryId: null,
          entryDate: null,
          referenceNumber: null,
        },
      ],
      debitTotal: '4000.00',
      creditTotal: '4000.00',
      balancingSide: 'CREDIT',
      balancingAmount: '4000.00',
      closingSide: 'DEBIT',
      closingAmount: '4000.00',
      verdict: 'Closes with a debit balance of 4000.00, which is the normal side.',
    },
    ...overrides,
  };
}

describe('AccountDetailPage — the ledger tabs', () => {
  async function openTab(name: string) {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    getAccountLedgerMock.mockResolvedValue(ledgerReport());
    renderDetail();
    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('tab', { name }));
  }

  /**
   * A ledger is the most expensive read on this page and a good share of
   * visits here are not about it. The panel is always in the DOM (that is
   * what keeps `aria-controls` honest); its CONTENT is not.
   */
  it('does not fetch a ledger until the reader asks for one', async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    getAccountLedgerMock.mockResolvedValue(ledgerReport());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(getAccountLedgerMock).not.toHaveBeenCalled();
    // The panel exists regardless, so the tab it belongs to controls
    // something real.
    expect(screen.getByRole('tab', { name: 'Ledger' })).toHaveAttribute('aria-controls');
  });

  it('shows the opening balance, the running balance and the closing balance on the Ledger tab', async () => {
    await openTab('Ledger');

    // Twice on purpose: once as the summary figure a reader sees first,
    // and once as the first ROW of the balance column they follow down.
    await waitFor(() => expect(screen.getAllByText('Opening balance')).toHaveLength(2));
    // Opening, the running balance after the only posting, and closing —
    // every one of them the API's own figure.
    expect(screen.getAllByText('৳ 1,000.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('4,000.00').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'JE-2026-000001' })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
  });

  it('names the counter-account, which is what a filtered entry list could never do', async () => {
    await openTab('Ledger');
    await waitFor(() =>
      expect(screen.getByRole('link', { name: '1100 Cash at Bank' })).toHaveAttribute(
        'href',
        '/chart-of-accounts/1100',
      ),
    );
  });

  it("states the backend's reconciliation verdict rather than leaving it to the reader", async () => {
    await openTab('Ledger');
    await waitFor(() =>
      expect(screen.getByText(/Reconciles\. Opening balance of 1000\.00/)).toBeInTheDocument(),
    );
  });

  it('draws the T-account on its own tab', async () => {
    await openTab('T-account');

    await waitFor(() => expect(screen.getByText('Balance b/d')).toBeInTheDocument());
    expect(screen.getByText('Balance c/d')).toBeInTheDocument();
    expect(screen.getByText(/normal side/)).toBeInTheDocument();
  });

  it('passes the account id, not its code, to the ledger endpoint', async () => {
    await openTab('Ledger');
    await waitFor(() => expect(getAccountLedgerMock).toHaveBeenCalled());
    expect(getAccountLedgerMock.mock.calls[0]![0]).toBe('a1');
    expect(getAccountLedgerMock.mock.calls[0]![1]).toEqual(
      expect.objectContaining({ startDate: expect.any(String), endDate: expect.any(String) }),
    );
  });

  it('offers the General Ledger as a way out of one account into the whole period', async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'General Ledger' })).toHaveAttribute(
      'href',
      '/reports/general-ledger',
    );
  });
});
