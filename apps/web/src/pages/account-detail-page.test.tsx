import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, TrialBalanceDto } from '@nfos/shared';
import { AccountDetailPage } from './account-detail-page.js';

const { getAccountByCodeMock, getFounderMock, getTrialBalanceMock } = vi.hoisted(() => ({
  getAccountByCodeMock: vi.fn(),
  getFounderMock: vi.fn(),
  getTrialBalanceMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { getAccountByCode: getAccountByCodeMock },
    foundersApi: { getFounder: getFounderMock },
    reportsApi: { getTrialBalance: getTrialBalanceMock },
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
    ...overrides,
  };
}

function trialBalance(overrides: Partial<TrialBalanceDto> = {}): TrialBalanceDto {
  return {
    asOf: '2026-01-01T00:00:00.000Z',
    lines: [],
    totalDebit: '0.00',
    totalCredit: '0.00',
    balanced: true,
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
            accountCode: '6200',
            accountName: 'Tooling & Subscriptions',
            type: 'EXPENSE',
            debitBalance: '4500.00',
            creditBalance: '0.00',
          },
        ],
      }),
    );
    renderDetail();

    await waitFor(() => expect(screen.getByText('৳4,500.00')).toBeInTheDocument());
    expect(getTrialBalanceMock).toHaveBeenCalled();
  });

  it('shows zero balances when the account has no trial-balance activity', async () => {
    getAccountByCodeMock.mockResolvedValue(account());
    getTrialBalanceMock.mockResolvedValue(trialBalance());
    renderDetail();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.getAllByText('৳0.00')).toHaveLength(2);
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
