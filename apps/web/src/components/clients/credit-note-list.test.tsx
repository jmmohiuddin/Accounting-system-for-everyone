import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { CreditNoteList } from './credit-note-list.js';

const { listCreditNotesMock } = vi.hoisted(() => ({ listCreditNotesMock: vi.fn() }));
vi.mock('@/api/endpoints/credit-notes.js', () => ({
  listCreditNotes: listCreditNotesMock,
  recordCreditNote: vi.fn(),
}));

function note(overrides = {}) {
  return {
    id: 'cn-1',
    invoiceId: 'inv-1',
    noteDate: '2026-09-17T00:00:00.000Z',
    amount: '82500.00',
    kind: 'BAD_DEBT_WRITE_OFF' as const,
    reason: 'Chased four times, business has closed',
    journalEntryId: 'entry-7',
    createdByFounderId: 'f-1',
    createdAt: '2026-09-17T00:00:00.000Z',
    ...overrides,
  };
}

function renderList() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="SIMPLE">
        <MemoryRouter>
          <CreditNoteList invoiceId="inv-1" />
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('CreditNoteList', () => {
  it('lists what came off, why, and when — each linked to the entry behind it', async () => {
    listCreditNotesMock.mockResolvedValue([note()]);
    renderList();

    await waitFor(() => expect(screen.getByText('They were not going to pay')).toBeInTheDocument());
    expect(screen.getByText('Chased four times, business has closed')).toBeInTheDocument();
    // §7.3 in a table: day, abbreviated month, year — never a
    // locale-dependent `9/17/2026`. The month abbreviation itself is the
    // platform's (en-GB renders September as "Sept"), so the assertion
    // pins the shape rather than one ICU version's spelling of it.
    expect(screen.getByText(/^17 Sept?\.? 2026$/)).toBeInTheDocument();
    // N-05: the currency is in the column header, so the row carries digits.
    expect(screen.getByText('82,500.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View entry' })).toHaveAttribute(
      'href',
      '/journal/entry-7',
    );
  });

  /** The three kinds are three different facts and are named as such —
   * "BAD_DEBT_WRITE_OFF" is a database value, not something anyone reads. */
  it('names each kind in words rather than showing the stored value', async () => {
    listCreditNotesMock.mockResolvedValue([note({ kind: 'SALES_RETURN' })]);
    renderList();

    await waitFor(() => expect(screen.getByText('They sent the work back')).toBeInTheDocument());
    expect(screen.queryByText('SALES_RETURN')).not.toBeInTheDocument();
  });

  /**
   * The list endpoint does not exist yet: `POST /invoices/:id/credit-notes`
   * is live and there is no GET beside it. That is a missing capability
   * rather than a broken page, so it says so in one quiet line — C-03
   * reserves the destructive alert for a failed integrity check, and
   * putting one on every invoice page would spend the reader's alarm on
   * something that is nobody's emergency.
   */
  it('says the list is unavailable, quietly, rather than raising an alarm', async () => {
    listCreditNotesMock.mockRejectedValue(new Error('Not Found'));
    renderList();

    await waitFor(() =>
      expect(
        screen.getByText("Anything already taken off this invoice can't be listed here yet."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /** §11.3: never a bare "No data". */
  it('says plainly when nothing has come off', async () => {
    listCreditNotesMock.mockResolvedValue([]);
    renderList();

    await waitFor(() =>
      expect(screen.getByText('Nothing has been taken off this invoice.')).toBeInTheDocument(),
    );
  });

  /**
   * V-01. The heading deliberately avoids the plural: `tier1-terms.ts`
   * allows the singular phrase "credit note" only, so "Credit notes" as a
   * heading would leak the word `credit` on its own on every invoice page
   * in the product. The term is still named once, in the singular,
   * underneath — V-02 keeps the vocabulary available rather than hiding it.
   */
  it('names the term once, in the singular, and leaks nothing in Simple mode', async () => {
    listCreditNotesMock.mockResolvedValue([note()]);
    renderList();

    await waitFor(() =>
      expect(screen.getByText('Amounts taken off this invoice')).toBeInTheDocument(),
    );
    expect(screen.getByText(/Each one is a credit note\./)).toBeInTheDocument();

    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
