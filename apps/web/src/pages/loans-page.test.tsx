import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoanDto } from '@/api/endpoints/loans.js';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { LoansPage } from './loans-page.js';

const { listLoansMock, createLoanMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  listLoansMock: vi.fn(),
  createLoanMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));

vi.mock('@/api/endpoints/loans.js', () => ({
  listLoans: listLoansMock,
  createLoan: createLoanMock,
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock } };
});

function loan(overrides: Partial<LoanDto> = {}): LoanDto {
  return {
    id: 'loan-1',
    lenderName: 'City Bank',
    principal: '500000.00',
    interestRate: '0.120000',
    startDate: '2026-08-01T00:00:00.000Z',
    termMonths: 24,
    notesPayableAccountId: 'acc-np',
    interestExpenseAccountId: 'acc-ie',
    interestPayableAccountId: 'acc-ip',
    drawdownJournalEntryId: 'je-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/loans']}>
        <ModeProvider initialMode={mode}>
          <LoansPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listMoneyAccountsMock.mockResolvedValue([]);
  listLoansMock.mockResolvedValue([loan()]);
});

describe('LoansPage', () => {
  it('shows the rate exactly as the API sends it, and never converts it to a percentage here', async () => {
    // A6 puts every financial computation on the server, and a rate is not
    // an exception: it multiplies money, so it inherits money's rules.
    // Rendering "12.0%" would mean the client multiplied by 100 — and the
    // wire carries no display-ready percentage to render instead. Reported
    // as an API gap rather than papered over here.
    renderPage();
    await waitFor(() => expect(screen.getByText('0.120000')).toBeInTheDocument());
    expect(screen.queryByText('12.0%')).toBeNull();
  });

  it('T-01: money is right-aligned and tabular, so a column of loans scans down the page', async () => {
    const { container } = renderPage();
    await waitFor(() => expect(screen.getByText('৳ 5,00,000.00')).toBeInTheDocument());

    const cell = screen.getByText('৳ 5,00,000.00');
    expect(cell.className).toContain('text-right');
    expect(cell.className).toContain('tabular-nums');
    expect(container.querySelector('table')).not.toBeNull();
  });

  it('the lender opens the loan, because the list is a way in and not the whole record', async () => {
    renderPage();
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'City Bank' })).toHaveAttribute(
        'href',
        '/loans/loan-1',
      ),
    );
  });

  it('§11.3: an empty register says what recording one would do, not just that it is empty', async () => {
    listLoansMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No loans yet')).toBeInTheDocument());
    expect(
      screen.getByText(/repayment schedule is generated at the same time/),
    ).toBeInTheDocument();
  });

  it('V-01: refuses in Simple mode, because every row leads to a schedule that cannot be shown there', async () => {
    const { container } = renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
