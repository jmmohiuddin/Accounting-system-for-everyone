import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdjustmentProposalDto } from '@/api/endpoints/adjustments.js';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { AdjustmentsPage } from './adjustments-page.js';

const {
  listProposalsMock,
  postAdjustmentMock,
  skipAdjustmentMock,
  recordAccruedExpenseMock,
  settleAccruedExpenseMock,
  recordAccruedRevenueMock,
  collectAccruedRevenueMock,
  listAccountsMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  listProposalsMock: vi.fn(),
  postAdjustmentMock: vi.fn(),
  skipAdjustmentMock: vi.fn(),
  recordAccruedExpenseMock: vi.fn(),
  settleAccruedExpenseMock: vi.fn(),
  recordAccruedRevenueMock: vi.fn(),
  collectAccruedRevenueMock: vi.fn(),
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));

vi.mock('@/api/endpoints/adjustments.js', () => ({
  listProposals: listProposalsMock,
  postAdjustment: postAdjustmentMock,
  skipAdjustment: skipAdjustmentMock,
  recordAccruedExpense: recordAccruedExpenseMock,
  settleAccruedExpense: settleAccruedExpenseMock,
  recordAccruedRevenue: recordAccruedRevenueMock,
  collectAccruedRevenue: collectAccruedRevenueMock,
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

const EXPLANATION =
  'Without this entry the balance sheet still shows 10000.00 sitting in Prepaid Expenses as ' +
  'something the business has yet to receive, even though 2026-08-01 to 2026-08-31 has already ' +
  'been used up — so assets are overstated by 10000.00 and profit is overstated by the same ' +
  'amount, because Insurance Expense is missing a cost this period genuinely incurred.';

function proposal(overrides: Partial<AdjustmentProposalDto> = {}): AdjustmentProposalDto {
  return {
    scheduleId: 'sched-1',
    itemType: 'PREPAID_EXPENSE',
    itemId: 'item-1',
    description: 'Twelve months of office insurance',
    periodNumber: 1,
    periodStart: '2026-08-01T00:00:00.000Z',
    periodEnd: '2026-08-31T00:00:00.000Z',
    amount: '10000.00',
    debit: {
      accountId: 'acc-exp',
      accountCode: '6300',
      accountName: 'Insurance Expense',
      amount: '10000.00',
    },
    credit: {
      accountId: 'acc-prepaid',
      accountCode: '1400',
      accountName: 'Prepaid Expenses',
      amount: '10000.00',
    },
    explanation: EXPLANATION,
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/adjustments']}>
        <ModeProvider initialMode={mode}>
          <AdjustmentsPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listAccountsMock.mockResolvedValue([]);
  listMoneyAccountsMock.mockResolvedValue([]);
  listProposalsMock.mockResolvedValue([proposal()]);
});

describe('AdjustmentsPage', () => {
  it('FR-135: renders the engine’s explanation verbatim, not a summary of it', async () => {
    // `adjustment-service/explanations.ts` names the misstatement — which
    // number on which statement is wrong, in which direction, and by how
    // much — because that is what makes accepting or rejecting a proposal
    // a real decision rather than a rubber stamp. Summarising it or hiding
    // it behind a "why?" disclosure would take the decision away again.
    renderPage();
    await waitFor(() => expect(screen.getByText(EXPLANATION)).toBeInTheDocument());
  });

  it('TR-ADJ-01: every proposal is accepted or rejected on its own — there is no bulk accept', async () => {
    // The API deliberately has no "post everything due" endpoint, because
    // nothing may post without review. A bulk button here would defeat the
    // rule the whole module is shaped around, so its absence is asserted
    // rather than left to a reviewer to notice.
    listProposalsMock.mockResolvedValue([
      proposal(),
      proposal({ scheduleId: 'sched-2', description: 'A year of hosting', amount: '2500.00' }),
    ]);
    renderPage();

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Accept and post' })).toHaveLength(2),
    );
    expect(screen.getAllByRole('button', { name: 'Reject' })).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: /accept all|post all|accept everything/i }),
    ).toBeNull();
  });

  it('A6: shows the engine’s own amount, including the residual it puts on the last period', async () => {
    // 120000.00 over 12 periods is 10000.00 a month — except the final one,
    // which carries the rounding residual so the parts sum exactly to the
    // whole. A client that divided the total itself would render 10000.00
    // here and disagree with the ledger by a paisa, on a schedule whose
    // entire purpose is that the two cannot disagree.
    listProposalsMock.mockResolvedValue([
      proposal({ periodNumber: 12, amount: '10000.04', debit: proposal().debit }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getAllByText('৳ 10,000.04').length).toBeGreaterThan(0));
  });

  it('TR-JOB-01: "already posted" reads differently from "just posted"', async () => {
    // A resubmit answers with the FIRST entry rather than making a second
    // one. Reporting that as a fresh posting would tell a founder two
    // entries exist where there is one.
    postAdjustmentMock.mockResolvedValue({
      schedule: {
        id: 'sched-1',
        itemType: 'PREPAID_EXPENSE',
        itemId: 'item-1',
        periodNumber: 1,
        periodStart: '2026-08-01T00:00:00.000Z',
        periodEnd: '2026-08-31T00:00:00.000Z',
        amount: '10000.00',
        status: 'POSTED',
        journalEntryId: 'je-1',
        postedAt: '2026-09-01T00:00:00.000Z',
        createdAt: '2026-07-01T00:00:00.000Z',
      },
      journalEntryId: 'je-1',
      referenceNumber: 'JE-2026-0091',
      alreadyPosted: true,
    });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Accept and post' }));

    await waitFor(() => expect(screen.getByText(/had already been posted/)).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'JE-2026-0091' })).toHaveAttribute(
      'href',
      '/journal/je-1',
    );
  });

  it('a rejection says the plan was cancelled, not deleted', async () => {
    // DL-01: a skipped schedule row is never removed, so the plan stays
    // auditable. Copy that said "deleted" would describe a different, and
    // untrue, thing.
    skipAdjustmentMock.mockResolvedValue({});
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.getByText(/cancelled, not deleted/)).toBeInTheDocument());
  });

  it('A-06: the two lines of a proposal are a real table with a caption and row headers', async () => {
    // Screen-reader users are among the people most poorly served by
    // accounting software, and a pair of divs styled as columns is exactly
    // how that happens.
    renderPage();

    const table = await screen.findByRole('table', {
      name: /two lines this adjustment would produce/i,
    });
    expect(within(table).getByRole('rowheader', { name: 'Debit' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'Credit' })).toBeInTheDocument();
  });

  it('V-01: in Simple mode it refuses rather than naming which side is which', async () => {
    const { container } = renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
