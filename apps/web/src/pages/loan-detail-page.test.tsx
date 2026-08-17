import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoanScheduleDto, LoanWithScheduleDto } from '@/api/endpoints/loans.js';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { LoanDetailPage } from './loan-detail-page.js';

const {
  getLoanMock,
  getCurrentLongTermSplitMock,
  accrueInterestMock,
  recordRepaymentMock,
  archiveLoanMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  getLoanMock: vi.fn(),
  getCurrentLongTermSplitMock: vi.fn(),
  accrueInterestMock: vi.fn(),
  recordRepaymentMock: vi.fn(),
  archiveLoanMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));

vi.mock('@/api/endpoints/loans.js', () => ({
  getLoan: getLoanMock,
  getCurrentLongTermSplit: getCurrentLongTermSplitMock,
  accrueInterest: accrueInterestMock,
  recordRepayment: recordRepaymentMock,
  archiveLoan: archiveLoanMock,
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock } };
});

function scheduleRow(overrides: Partial<LoanScheduleDto> = {}): LoanScheduleDto {
  return {
    id: 'ls-1',
    loanId: 'loan-1',
    periodNumber: 1,
    dueDate: '2026-09-01T00:00:00.000Z',
    principalPortion: '20833.33',
    interestPortion: '5000.00',
    closingBalance: '479166.67',
    status: 'POSTED',
    journalEntryId: 'je-2',
    postedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function loan(overrides: Partial<LoanWithScheduleDto> = {}): LoanWithScheduleDto {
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
    schedule: [
      scheduleRow(),
      scheduleRow({
        id: 'ls-2',
        periodNumber: 2,
        status: 'SCHEDULED',
        journalEntryId: null,
        postedAt: null,
      }),
    ],
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/loans/loan-1']}>
        <ModeProvider initialMode={mode}>
          <Routes>
            <Route path="/loans/:id" element={<LoanDetailPage />} />
          </Routes>
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listMoneyAccountsMock.mockResolvedValue([]);
  getLoanMock.mockResolvedValue(loan());
  getCurrentLongTermSplitMock.mockResolvedValue({
    loanId: 'loan-1',
    asOfDate: '2026-12-31T00:00:00.000Z',
    currentPortion: '250000.00',
    longTermPortion: '229166.67',
    outstandingPrincipal: '479166.67',
  });
});

describe('LoanDetailPage', () => {
  it('AC-154: shows the outstanding principal the API returned, never a sum computed here', async () => {
    // The endpoint's guarantee is that the two halves sum exactly to the
    // outstanding principal, and it returns the total for that reason. A
    // client that added the halves itself could round differently and show
    // a total that disagreed with the two lines directly above it — on a
    // figure the Balance Sheet presents.
    renderPage();

    const table = await screen.findByRole('table', { name: /Outstanding principal on this loan/ });
    expect(within(table).getByText('৳ 2,50,000.00')).toBeInTheDocument();
    expect(within(table).getByText('৳ 2,29,166.67')).toBeInTheDocument();
    expect(within(table).getByText('৳ 4,79,166.67')).toBeInTheDocument();
  });

  it('F-42: the split is asked for AT a date, because the same loan splits differently on another one', async () => {
    renderPage();
    await waitFor(() => expect(getCurrentLongTermSplitMock).toHaveBeenCalled());

    await userEvent.clear(screen.getByLabelText('As at'));
    await userEvent.type(screen.getByLabelText('As at'), '2027-03-31');

    await waitFor(() =>
      expect(getCurrentLongTermSplitMock).toHaveBeenCalledWith('loan-1', '2027-03-31'),
    );
  });

  it('says in words which instalments have actually been recorded and which are still a plan', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByText('Posted')).toBeInTheDocument());
    expect(screen.getByText('Scheduled')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 periods posted')).toBeInTheDocument();
  });

  it('N-07: an instalment with no interest shows zero, not "not meaningful"', async () => {
    // ScheduleTable renders an ABSENT money key as "not meaningful" now,
    // so all four money columns have to be stated on every row. An
    // interest-free instalment is a real zero and must read as one —
    // "not meaningful" would tell a founder the figure could not be worked
    // out, on a schedule where it plainly could.
    getLoanMock.mockResolvedValue(loan({ schedule: [scheduleRow({ interestPortion: '0.00' })] }));
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 0.00')).toBeInTheDocument());
    expect(screen.queryByText('not meaningful')).toBeNull();
  });

  it('reports what an accrual did, including when nothing was due', async () => {
    // "Nothing was due" and "one period was accrued" are different facts,
    // and the endpoint is idempotent precisely so a second run for the same
    // period does nothing. Reporting both as success would tell a founder
    // interest was recognised twice.
    accrueInterestMock.mockResolvedValue({ accrued: null, remaining: 23 });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Accrue it' }));

    await waitFor(() =>
      expect(
        screen.getByText(/Nothing was due at that date\. 23 period\(s\) left/),
      ).toBeInTheDocument(),
    );
  });

  it('a repayment records principal and interest separately, because they mean different things', async () => {
    renderPage();

    const submit = await screen.findByRole('button', { name: 'Record the repayment' });
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText('Principal paid')).toBeInTheDocument();
    expect(screen.getByLabelText('Interest paid')).toBeInTheDocument();
    expect(recordRepaymentMock).not.toHaveBeenCalled();
  });

  it('an archived loan says nothing was deleted, because DL-01 means exactly that', async () => {
    getLoanMock.mockResolvedValue(loan({ archivedAt: '2026-12-01T00:00:00.000Z' }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Archived')).toBeInTheDocument());
    expect(screen.getByText(/Nothing has been deleted/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive this loan' })).toBeNull();
  });

  it('V-01: refuses in Simple mode rather than leaking the schedule’s own status words', async () => {
    const { container } = renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
