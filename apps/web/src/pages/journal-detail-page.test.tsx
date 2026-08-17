import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, ReversalResultDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { LearningProvider, type AppMode } from '@/components/learning';
import { ModeProvider } from '@/mode';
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
    reversedByEntryId: null,
    sourceEntryId: null,
    sourceType: null,
    sourceId: null,
    lines: [],
    ...overrides,
  };
}

function renderDetail(id = 'je1', mode: AppMode = 'simple') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      {/*
       * `ModeProvider` as well as `LearningProvider`: this page mounts
       * `TraceDialog`, which calls `useMode()` directly, and `useMode()`
       * THROWS outside a provider rather than falling back. The learning
       * seam exists precisely so a component need not do that (see
       * `account-select.tsx`'s note), but Trace does, so its host's tests
       * have to supply one. Both are set to the same mode so the two
       * systems cannot disagree inside one render.
       */}
      <ModeProvider initialMode={mode === 'accounting' ? 'ACCOUNTING' : 'SIMPLE'}>
        <LearningProvider mode={mode}>
          <NotificationProvider>
            <MemoryRouter initialEntries={[`/journal/${id}`]}>
              <Routes>
                <Route path="/journal/:id" element={<JournalDetailPage />} />
                <Route path="/journal" element={<div>Journal List Page</div>} />
              </Routes>
            </MemoryRouter>
          </NotificationProvider>
        </LearningProvider>
      </ModeProvider>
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

  it('offers the correction for a normal entry, and posts a reversal on confirm', async () => {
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
    // CP-04: offered as a correction, never as a delete — and the word
    // "reverse" is Accounting-mode wording, so it must not appear here.
    await user.click(screen.getByRole('button', { name: /Undo with a correction/ }));
    await user.click(screen.getByRole('button', { name: 'Record the correction' }));

    await waitFor(() => expect(reverseJournalEntryMock).toHaveBeenCalledWith('je1', undefined));
  });

  /**
   * V-01. This page is the destination of the Consequence Panel's "See the
   * bookkeeping detail", so a Simple-mode reader reaches it by design. The
   * words it used to reach for — "Ledger Lines", "posted", "Back to Journal" —
   * are four of the fourteen Tier 1 terms, and §13.3 requires two whole
   * labels rather than one sentence with a term substituted into it.
   */
  it('writes its captions in the reader’s own vocabulary, both ways', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry());

    const simple = renderDetail();
    await waitFor(() => expect(screen.getByText('Everything this changed')).toBeInTheDocument());
    expect(
      screen.getByRole('link', { name: /Back to what you have recorded/ }),
    ).toBeInTheDocument();
    const simpleText = (simple.container.textContent ?? '').toLowerCase();
    for (const banned of ['ledger', 'journal', 'posted']) {
      expect(simpleText, `the detail page leaks "${banned}" in Simple mode`).not.toContain(banned);
    }
    simple.unmount();

    const accounting = renderDetail('je1', 'accounting');
    await waitFor(() => expect(screen.getByText('Ledger Lines')).toBeInTheDocument());
    expect(accounting.container.textContent).toContain('posted');
  });

  it('hides the correction action for a REVERSAL entry (BR-02: a reversal can never be reversed)', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ entryType: 'REVERSAL' }));
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /correction/i })).not.toBeInTheDocument();
  });

  it('hides the correction action for a Profit/Loss Allocation sweep (BR-26: reverse the source entry instead)', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ sourceEntryId: 'je-source' }));
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /correction/i })).not.toBeInTheDocument();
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

  /**
   * FR-42's other direction, which did not work at all until
   * `reversedByEntryId` stopped being stripped by the response schema (see
   * `apps/api/test/api/journal-response-shape.test.ts`). The database link
   * points one way — the reversing row carries `reversalOfEntryId` — so an
   * entry could say what it corrects and could never say that it had itself
   * been corrected.
   */
  it('says an entry has already been corrected, and links to the correction', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ reversedByEntryId: 'je-correction' }));
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.getByText(/Already corrected by/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'this correction' })).toHaveAttribute(
      'href',
      '/journal/je-correction',
    );
  });

  it('writes that caption in the accountant’s vocabulary too', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ reversedByEntryId: 'je-correction' }));
    renderDetail('je1', 'accounting');

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.getByText(/Already reversed by/)).toBeInTheDocument();
  });

  it('hides the correction action once the entry has already been corrected', async () => {
    // `journal_entries.reversal_of_entry_id` is UNIQUE, so a second reversal
    // of the same entry fails on the constraint rather than on a rule — an
    // unrecognised database error rather than a sentence. Offering the
    // button would be offering an action guaranteed to fail.
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);
    getJournalEntryMock.mockResolvedValue(entry({ reversedByEntryId: 'je-correction' }));
    renderDetail();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /correction/i })).not.toBeInTheDocument();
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
    await user.click(screen.getByRole('button', { name: /Undo with a correction/ }));
    await user.click(screen.getByRole('button', { name: 'Record the correction' }));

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

    // What this test is for: the button opens Trace, scoped to THIS entry.
    expect(traceEntityMock).toHaveBeenCalledWith('journal-entry', 'je1');
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

    // Asserted on the row being THERE, not on what the event is called.
    // `TraceDialog` owns that wording and it is mode-dependent — it used to
    // render a fixed "Posted", which is a Tier 1 term and therefore wrong
    // in Simple mode, and it now words the label per mode. Pinning this
    // page's test to that copy made a correct fix over there look like a
    // failure over here; the label has its own tests where it belongs.
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText(/dddddddd/)).toBeInTheDocument());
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
