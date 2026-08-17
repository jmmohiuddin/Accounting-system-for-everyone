import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, PaginatedResponseDto } from '@nfos/shared';
import { LearningProvider, type AppMode } from '@/components/learning';
import { JournalPage } from './journal-page.js';

const { listJournalEntriesMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  listJournalEntriesMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    journalApi: { listJournalEntries: listJournalEntriesMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function entry(overrides: Partial<JournalEntryDto> = {}): JournalEntryDto {
  return {
    id: 'je1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    entryDate: '2026-01-15T00:00:00.000Z',
    serverCreatedAt: '2026-01-15T00:00:00.000Z',
    createdByFounderId: 'f1',
    reason: 'Domain renewal',
    reversalOfEntryId: null,
    reversedByEntryId: null,
    sourceEntryId: null,
    sourceType: null,
    sourceId: null,
    lines: [],
    ...overrides,
  };
}

function page(
  items: JournalEntryDto[],
  nextCursor: string | null = null,
): PaginatedResponseDto<JournalEntryDto> {
  return { items, nextCursor };
}

function renderPage(initialEntries: string[] = ['/journal'], mode: AppMode = 'simple') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LearningProvider mode={mode}>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/journal" element={<JournalPage />} />
            <Route path="/journal/new" element={<div>New Entry Page</div>} />
          </Routes>
        </MemoryRouter>
      </LearningProvider>
    </QueryClientProvider>,
  );
}

describe('JournalPage', () => {
  it('renders a row per entry once the list resolves', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listJournalEntriesMock.mockResolvedValue(page([entry()]));
    renderPage();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
  });

  /**
   * V-01: "journal" is a Tier 1 term, and this list is where the entry detail
   * page's own back link lands a Simple-mode reader who arrived from the
   * Consequence Panel. The empty state is the string most often missed by a
   * terminology pass, which is exactly why it is pinned here.
   */
  it('shows the empty state in the reader’s own vocabulary when there are no entries yet', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listJournalEntriesMock.mockResolvedValue(page([]));
    renderPage();

    await waitFor(() => expect(screen.getByText('Nothing recorded yet')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'What you have recorded' })).toBeInTheDocument();
    expect(screen.queryByText(/journal/i)).not.toBeInTheDocument();
  });

  it('uses the accounting captions in Accounting mode', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listJournalEntriesMock.mockResolvedValue(page([]));
    renderPage(['/journal'], 'accounting');

    await waitFor(() => expect(screen.getByText('No journal entries yet')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Journal' })).toBeInTheDocument();
  });

  it('Next is disabled with no nextCursor, enabled once the backend reports one', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listJournalEntriesMock.mockResolvedValue(page([entry()], 'cursor-2'));
    renderPage();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).not.toBeDisabled());
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });

  it('shows an error alert if the list fails to load', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    const { ApiError } = await import('@/api');
    listJournalEntriesMock.mockRejectedValue(
      new ApiError({ error: { code: 'INTERNAL', message: 'boom', requestId: 'r1' } }, 500),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });

  it('a moneyAccountId in the URL (Money Accounts "View in Journal" deep link) pre-filters the list', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
    ]);
    listJournalEntriesMock.mockResolvedValue(page([entry()]));
    renderPage(['/journal?moneyAccountId=ma1']);

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(listJournalEntriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ moneyAccountId: 'ma1' }),
    );
    await waitFor(() => expect(screen.getByLabelText('Money Location')).toHaveValue('ma1'));
  });

  /**
   * The variance drill-through, which is the reason these two params are read.
   *
   * An account drill needs no period — "everything that touched Main Bank" is
   * a complete question. A variance drill is the opposite: the entries behind
   * a *change* are precisely the ones dated between the two comparison
   * columns, so a link that dropped the dates would land the reader on an
   * unfiltered list and show them a different set of entries than the figure
   * they clicked. That is worse than no link, which is why
   * `StatementRow.varianceDrillTo` was left unpopulated until this worked.
   */
  it('a dateFrom/dateTo in the URL (statement variance drill-through) bounds the list to that period', async () => {
    listJournalEntriesMock.mockResolvedValue(page([entry()]));
    renderPage(['/journal?dateFrom=2026-04-01&dateTo=2026-04-30']);

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(listJournalEntriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ dateFrom: '2026-04-01', dateTo: '2026-04-30' }),
    );
    // Shown in the filter UI as well as sent to the API. A reader who arrives
    // on a bounded list must be able to see that it is bounded, or the missing
    // entries look like missing data (F-10).
    await waitFor(() => expect(screen.getByLabelText('From')).toHaveValue('2026-04-01'));
    expect(screen.getByLabelText('To')).toHaveValue('2026-04-30');
  });

  /**
   * The dates are the period an account drill is *not* bounded by, so a link
   * that carries only an account must not acquire one. Asserted because the
   * seed builds one object from four params, and a default slipped into that
   * object would silently narrow every existing "View in Journal" link.
   */
  it('leaves the period unbounded when the link carries no dates', async () => {
    listJournalEntriesMock.mockResolvedValue(page([entry()]));
    renderPage(['/journal?accountId=acc1']);

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    const filters = listJournalEntriesMock.mock.calls[0]?.[0];
    expect(filters).not.toHaveProperty('dateFrom');
    expect(filters).not.toHaveProperty('dateTo');
  });
});
