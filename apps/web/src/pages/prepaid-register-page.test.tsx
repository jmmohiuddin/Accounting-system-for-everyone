import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdjustmentScheduleDto, PrepaidItemDto } from '@/api/endpoints/adjustments.js';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { PrepaidRegisterPage } from './prepaid-register-page.js';

const {
  listPrepaidItemsMock,
  listScheduleMock,
  createPrepaidItemMock,
  listAccountsMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  listPrepaidItemsMock: vi.fn(),
  listScheduleMock: vi.fn(),
  createPrepaidItemMock: vi.fn(),
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));

vi.mock('@/api/endpoints/adjustments.js', () => ({
  listPrepaidItems: listPrepaidItemsMock,
  listSchedule: listScheduleMock,
  createPrepaidItem: createPrepaidItemMock,
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function item(overrides: Partial<PrepaidItemDto> = {}): PrepaidItemDto {
  return {
    id: 'item-1',
    description: 'Twelve months of office insurance',
    totalAmount: '120000.00',
    coverageStart: '2026-08-01T00:00:00.000Z',
    coverageEnd: '2027-07-31T00:00:00.000Z',
    periodCount: 12,
    prepaidAccountId: 'acc-prepaid',
    expenseAccountId: 'acc-exp',
    sourceJournalEntryId: 'je-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function scheduleRow(overrides: Partial<AdjustmentScheduleDto> = {}): AdjustmentScheduleDto {
  return {
    id: 'sched-1',
    itemType: 'PREPAID_EXPENSE',
    itemId: 'item-1',
    periodNumber: 1,
    periodStart: '2026-08-01T00:00:00.000Z',
    periodEnd: '2026-08-31T00:00:00.000Z',
    amount: '10000.00',
    status: 'POSTED',
    journalEntryId: 'je-2',
    postedAt: '2026-09-01T00:00:00.000Z',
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
      <MemoryRouter initialEntries={['/prepaid']}>
        <ModeProvider initialMode={mode}>
          <PrepaidRegisterPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listAccountsMock.mockResolvedValue([]);
  listMoneyAccountsMock.mockResolvedValue([]);
  listPrepaidItemsMock.mockResolvedValue([item()]);
  listScheduleMock.mockResolvedValue([
    scheduleRow(),
    scheduleRow({
      id: 'sched-2',
      periodNumber: 2,
      status: 'SCHEDULED',
      journalEntryId: null,
      postedAt: null,
    }),
  ]);
});

describe('PrepaidRegisterPage', () => {
  it('shows the total paid as the API sent it, and never divides it up here', async () => {
    // A6. The per-period amount is the engine's — including the residual
    // `rounding.ts` puts on the last period — so this screen renders 120000
    // as the total and 10000 as the period figure, and computes neither
    // from the other.
    renderPage();
    await waitFor(() => expect(screen.getByText('৳ 1,20,000.00')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Show schedule' }));
    await waitFor(() => expect(screen.getAllByText('৳ 10,000.00').length).toBeGreaterThan(0));
  });

  it('says in words which periods have actually been recorded and which are still a plan', async () => {
    // Mistaking a projection for a fact is a real financial error on a
    // schedule — a founder who reads next March's release as already booked
    // will close on the wrong number. The word carries it, because a tint
    // or a dashed rule means nothing on a black-and-white printout.
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Show schedule' }));

    await waitFor(() => expect(screen.getByText('Posted')).toBeInTheDocument());
    expect(screen.getByText('Scheduled')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 periods posted')).toBeInTheDocument();
  });

  it('a cancelled period says so, rather than reading as one still to come', async () => {
    // A SKIPPED row is never deleted (DL-01), and the shared schedule table
    // has only "posted" and "scheduled" — so folding a cancellation into
    // "Scheduled" would tell the reader it is still coming.
    listScheduleMock.mockResolvedValue([
      scheduleRow({ status: 'SKIPPED', journalEntryId: null, postedAt: null }),
    ]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Show schedule' }));

    await waitFor(() => expect(screen.getByText('Period 1 — cancelled')).toBeInTheDocument());
  });

  it('N-07: a period that genuinely releases nothing shows zero, not "not meaningful"', async () => {
    // ScheduleTable now renders BOTH `null` and an ABSENT key as "not
    // meaningful" for a money column. That is the right call — a figure
    // that could not be computed and a figure that is genuinely zero are
    // different facts, and the old code quietly turned the first into the
    // second — but it moves work onto this row mapping: every money key
    // must be stated, and a real zero stated as '0.00'. Passing an
    // optional field straight through would now put "not meaningful" on a
    // period that is simply zero, which is the same lie in the other
    // direction.
    listScheduleMock.mockResolvedValue([scheduleRow({ amount: '0.00' })]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Show schedule' }));

    await waitFor(() => expect(screen.getByText('৳ 0.00')).toBeInTheDocument());
    expect(screen.queryByText('not meaningful')).toBeNull();
  });

  it('F-09: the form refuses to submit while incomplete, and says what is missing', async () => {
    renderPage();

    const submit = await screen.findByRole('button', { name: 'Record it' });
    expect(submit).toBeDisabled();
    expect(
      screen.getByText('Every field above is needed before this can be recorded.'),
    ).toBeInTheDocument();
    expect(createPrepaidItemMock).not.toHaveBeenCalled();
  });

  it('V-01: refuses in Simple mode rather than leaking the schedule’s own status words', async () => {
    // The schedule distinguishes fact from projection primarily by the
    // words "Posted" and "Scheduled", and *posted* is Tier 1. Until those
    // words are mode-aware in the design system, this screen refuses.
    const { container } = renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
