import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, PaginatedResponseDto, TimelineEntryDto } from '@nfos/shared';
import { TimelinePage } from './timeline-page.js';
import { ModeProvider } from '@/mode';

const {
  getTimelineMock,
  getJournalEntryByReferenceMock,
  listFoundersMock,
  getFounderMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  getTimelineMock: vi.fn(),
  getJournalEntryByReferenceMock: vi.fn(),
  listFoundersMock: vi.fn(),
  getFounderMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    timelineApi: { getTimeline: getTimelineMock },
    journalApi: { getJournalEntryByReference: getJournalEntryByReferenceMock },
    foundersApi: { listFounders: listFoundersMock, getFounder: getFounderMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-01-15T00:00:00.000Z',
    description: 'Expense paid',
    amount: '-1500.00',
    founderId: null,
    reversalOfEntryId: null,
    ...overrides,
  };
}

function page(
  items: TimelineEntryDto[],
  nextCursor: string | null = null,
): PaginatedResponseDto<TimelineEntryDto> {
  return { items, nextCursor };
}

/** Rendered in Accounting mode: this suite was written against the
 * Accounting-mode wording, and Document 8 M-05 keeps both modes on the same
 * route, so the mode is the only thing that has to be stated. Simple-mode
 * vocabulary for this screen is covered by
 * `src/mode/simple-mode-vocabulary.test.tsx`. */
function renderPage(initialEntries: string[] = ['/timeline']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="ACCOUNTING">
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/timeline" element={<TimelinePage />} />
            <Route path="/journal/:id" element={<div>Journal Detail Page</div>} />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('TimelinePage', () => {
  it('renders a row per entry once the feed resolves', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    getTimelineMock.mockResolvedValue(page([entry()]));
    renderPage();

    await waitFor(() => expect(screen.getByText('Expense paid')).toBeInTheDocument());
  });

  it('shows the empty state when there is no activity yet', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    getTimelineMock.mockResolvedValue(page([]));
    renderPage();

    await waitFor(() => expect(screen.getByText('No activity yet')).toBeInTheDocument());
  });

  it('Next is disabled with no nextCursor, enabled once the backend reports one', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    getTimelineMock.mockResolvedValue(page([entry()], 'cursor-2'));
    renderPage();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).not.toBeDisabled());
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });

  it('shows an error alert if the feed fails to load', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    const { ApiError } = await import('@/api');
    getTimelineMock.mockRejectedValue(
      new ApiError({ error: { code: 'INTERNAL', message: 'boom', requestId: 'r1' } }, 500),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });

  it('a moneyAccountId in the URL pre-filters the feed (deep link)', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([
      { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
    ]);
    getTimelineMock.mockResolvedValue(page([entry()]));
    renderPage(['/timeline?moneyAccountId=ma1']);

    await waitFor(() => expect(screen.getByText('Expense paid')).toBeInTheDocument());
    expect(getTimelineMock).toHaveBeenCalledWith(
      expect.objectContaining({ moneyAccountId: 'ma1' }),
    );
    await waitFor(() => expect(screen.getByLabelText('Money Location')).toHaveValue('ma1'));
  });

  it('a founderId in the URL pre-filters the feed (deep link)', async () => {
    listFoundersMock.mockResolvedValue([{ id: 'f1', name: 'Rafiq' }]);
    listMoneyAccountsMock.mockResolvedValue([]);
    getTimelineMock.mockResolvedValue(page([entry({ founderId: 'f1' })]));
    renderPage(['/timeline?founderId=f1']);

    await waitFor(() => expect(screen.getByText('Expense paid')).toBeInTheDocument());
    expect(getTimelineMock).toHaveBeenCalledWith(expect.objectContaining({ founderId: 'f1' }));
    await waitFor(() => expect(screen.getByLabelText('Founder')).toHaveValue('f1'));
  });

  it('clicking a row opens the Event Detail dialog for that entry', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    getTimelineMock.mockResolvedValue(page([entry()]));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Expense paid')).toBeInTheDocument());
    await user.click(screen.getByText('Expense paid'));

    // Asserted by DESTINATION, not by label: this test is about the dialog
    // opening for the right entry. The link's wording differs by mode
    // ("See what we recorded" / "View full journal entry") and the mode
    // suite owns that distinction — duplicating it here would make an
    // unrelated test fail whenever the copy is tuned.
    expect(screen.getByRole('link', { name: /recorded|journal entry/i })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
  });

  it('reference search navigates straight to the Journal detail page', async () => {
    listFoundersMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    getTimelineMock.mockResolvedValue(page([]));
    const resolved: JournalEntryDto = {
      id: 'e1',
      referenceNumber: 'JE-2026-000001',
      entryType: 'EXPENSE',
      entryDate: '2026-01-15T00:00:00.000Z',
      serverCreatedAt: '2026-01-15T00:00:00.000Z',
      createdByFounderId: 'f1',
      reason: null,
      reversalOfEntryId: null,
      reversedByEntryId: null,
      sourceEntryId: null,
      sourceType: null,
      sourceId: null,
      lines: [],
    };
    getJournalEntryByReferenceMock.mockResolvedValue(resolved);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Find by reference number'), 'JE-2026-000001');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(screen.getByText('Journal Detail Page')).toBeInTheDocument());
  });
});
