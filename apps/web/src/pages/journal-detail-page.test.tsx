import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, ReversalResultDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { JournalDetailPage } from './journal-detail-page.js';

const {
  getJournalEntryMock,
  reverseJournalEntryMock,
  listAccountsMock,
  listMoneyAccountsMock,
  listFoundersMock,
  traceEntityMock,
} = vi.hoisted(() => ({
  getJournalEntryMock: vi.fn(),
  reverseJournalEntryMock: vi.fn(),
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
  traceEntityMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    journalApi: {
      getJournalEntry: getJournalEntryMock,
      reverseJournalEntry: reverseJournalEntryMock,
    },
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
    auditEventsApi: { traceEntity: traceEntityMock },
  };
});

function entry(overrides: Partial<JournalEntryDto> = {}): JournalEntryDto {
  return {
    id: 'je1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    entryDate: '2026-01-15T00:00:00.000Z',
    serverCreatedAt: '2026-01-15T00:10:00.000Z',
    createdByFounderId: 'f1',
    reason: 'Domain renewal',
    reversalOfEntryId: null,
    sourceEntryId: null,
    lines: [],
    ...overrides,
  };
}

function renderDetail(id = 'je1') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={[`/journal/${id}`]}>
          <Routes>
            <Route path="/journal/:id" element={<JournalDetailPage />} />
            <Route path="/journal" element={<div>Journal List Page</div>} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('JournalDetailPage', () => {
  it('renders the reference number, type, and reason once loaded', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry());
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.getByText('Domain renewal')).toBeInTheDocument();
  });

  it('shows a Reverse button for a normal entry, and posts a reversal on confirm', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry());
    const reversalResult: ReversalResultDto = {
      reversalOfOriginal: entry({
        id: 'je-rev',
        referenceNumber: 'JE-2026-000099',
        entryType: 'REVERSAL',
      }),
      reversalOfAllocation: null,
    };
    reverseJournalEntryMock.mockResolvedValue(reversalResult);
    const user = userEvent.setup();
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Reverse/ }));
    await user.click(screen.getByRole('button', { name: 'Reverse entry' }));

    await waitFor(() => expect(reverseJournalEntryMock).toHaveBeenCalledWith('je1', undefined));
  });

  it('hides the Reverse button for a REVERSAL entry (BR-02: a reversal can never be reversed)', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ entryType: 'REVERSAL' }));
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Reverse/ })).not.toBeInTheDocument();
  });

  it('hides the Reverse button for a Profit/Loss Allocation sweep (BR-26: reverse the source entry instead)', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ sourceEntryId: 'je-source' }));
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Reverse/ })).not.toBeInTheDocument();
  });

  it('shows a link back to the reversed entry when this entry is itself a reversal', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(
      entry({ entryType: 'REVERSAL', reversalOfEntryId: 'je-original' }),
    );
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'this entry' })).toHaveAttribute(
      'href',
      '/journal/je-original',
    );
  });

  it("shows the backend's rejection message in the confirm dialog if a reversal fails", async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry());
    const { ApiError } = await import('@/api');
    reverseJournalEntryMock.mockRejectedValue(
      new ApiError(
        { error: { code: 'VALIDATION_ERROR', message: 'Already reversed', requestId: 'r1' } },
        400,
      ),
    );
    const user = userEvent.setup();
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Reverse/ }));
    await user.click(screen.getByRole('button', { name: 'Reverse entry' }));

    await waitFor(() => expect(screen.getByText(/Already reversed/)).toBeInTheDocument());
  });

  it('the Trace button opens the audit trail dialog for this entry', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry());
    traceEntityMock.mockResolvedValue([
      {
        id: 'ae1',
        sequence: '1',
        eventType: 'journal.posted',
        entityType: 'journal-entry',
        entityId: 'je1',
        founderId: 'f1',
        payload: {},
        occurredAt: '2026-01-15T00:10:00.000Z',
        requestId: null,
        correlationId: null,
        prevHash: null,
        hash: 'd'.repeat(64),
      },
    ]);
    const user = userEvent.setup();
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Trace' }));

    expect(traceEntityMock).toHaveBeenCalledWith('journal-entry', 'je1');
    await waitFor(() => expect(screen.getByText('Posted')).toBeInTheDocument());
  });

  it('shows an error alert when the entry fails to load', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    const { ApiError } = await import('@/api');
    getJournalEntryMock.mockRejectedValue(
      new ApiError({ error: { code: 'NOT_FOUND', message: 'Not found', requestId: 'r1' } }, 404),
    );
    renderDetail('missing-id');

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});
