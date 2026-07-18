import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, PaginatedResponseDto } from '@nfos/shared';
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
    sourceEntryId: null,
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

function renderPage(initialEntries: string[] = ['/journal']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/journal/new" element={<div>New Entry Page</div>} />
        </Routes>
      </MemoryRouter>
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

  it('shows the empty state when there are no entries yet', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listJournalEntriesMock.mockResolvedValue(page([]));
    renderPage();

    await waitFor(() => expect(screen.getByText('No journal entries yet')).toBeInTheDocument());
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
});
