import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto } from '@nfos/shared';
import { JournalReferenceSearch } from './journal-reference-search.js';

const { getJournalEntryByReferenceMock } = vi.hoisted(() => ({
  getJournalEntryByReferenceMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    journalApi: { getJournalEntryByReference: getJournalEntryByReferenceMock },
  };
});

function entry(): JournalEntryDto {
  return {
    id: 'je-42',
    referenceNumber: 'JE-2026-000042',
    entryType: 'EXPENSE',
    entryDate: '2026-01-01T00:00:00.000Z',
    serverCreatedAt: '2026-01-01T00:00:00.000Z',
    createdByFounderId: 'f1',
    reason: null,
    reversalOfEntryId: null,
    sourceEntryId: null,
    sourceType: null,
    sourceId: null,
    reversedByEntryId: null,
    lines: [],
  };
}

function renderSearch() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/journal']}>
        <Routes>
          <Route path="/journal" element={<JournalReferenceSearch />} />
          <Route path="/journal/:id" element={<div>Detail page for a journal entry</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('JournalReferenceSearch', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('navigates to the entry detail page when a valid reference number resolves', async () => {
    getJournalEntryByReferenceMock.mockResolvedValue(entry());
    const user = userEvent.setup();
    renderSearch();

    await user.type(screen.getByLabelText('Find by reference number'), 'JE-2026-000042');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() =>
      expect(screen.getByText('Detail page for a journal entry')).toBeInTheDocument(),
    );
    expect(getJournalEntryByReferenceMock).toHaveBeenCalledWith('JE-2026-000042');
  });

  it('shows a not-found message instead of navigating when no entry matches', async () => {
    getJournalEntryByReferenceMock.mockRejectedValue(new Error('not found'));
    const user = userEvent.setup();
    renderSearch();

    await user.type(screen.getByLabelText('Find by reference number'), 'JE-2026-999999');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() =>
      expect(screen.getByText('No entry found with reference JE-2026-999999.')).toBeInTheDocument(),
    );
  });

  it('shows a format hint instead of submitting for a malformed reference number', async () => {
    const user = userEvent.setup();
    renderSearch();

    await user.type(screen.getByLabelText('Find by reference number'), 'not-a-reference');
    expect(screen.getByText('Format: JE-YYYY-NNNNNN')).toBeInTheDocument();
    expect(getJournalEntryByReferenceMock).not.toHaveBeenCalled();
  });
});
