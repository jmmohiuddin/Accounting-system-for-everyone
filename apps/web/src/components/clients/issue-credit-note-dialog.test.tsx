import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { IssueCreditNoteDialog } from './issue-credit-note-dialog.js';

const { recordCreditNoteMock } = vi.hoisted(() => ({ recordCreditNoteMock: vi.fn() }));
vi.mock('@/api/endpoints/credit-notes.js', () => ({
  recordCreditNote: recordCreditNoteMock,
  listCreditNotes: vi.fn(),
}));

function renderDialog(onPosted?: (id: string) => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <IssueCreditNoteDialog
              invoiceId="inv-1"
              invoiceNumber="INV-2026-000012"
              outstandingAmount="৳ 82,500.00"
              open
              onOpenChange={() => undefined}
              onPosted={onPosted}
            />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('IssueCreditNoteDialog (FR-74, FR-77)', () => {
  /**
   * ── The surprise this dialog exists to head off ───────────────────────
   *
   * Every other way of reducing what a customer owes — a receipt — has
   * cash arriving somewhere, so a founder who has only ever recorded
   * receipts will look for a money location here and not find one. The
   * dialog says it before the form rather than leaving the absence to be
   * noticed, and it never asks for a money location, because none is
   * involved.
   */
  it('says no money moves, and asks for no money location', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    expect(screen.getByText(/No money moves/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Paid from|Received into/)).not.toBeInTheDocument();
  });

  /**
   * D5 — explain at the point of consequence. The three kinds are three
   * different accounting facts, not three labels: a write-off is a cost
   * the business absorbed, a return undoes a sale, a discount reduces one.
   * Pick the wrong one and nothing on screen looks wrong afterwards, so
   * the consequence is stated beside the choice and changes with it.
   */
  it('states what each kind does to the business, and updates as the choice changes', async () => {
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    expect(screen.getByText(/becomes a cost the business absorbed this year/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('What happened'), 'SALES_RETURN');
    expect(screen.getByText(/The sale is undone/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('What happened'), 'SALES_DISCOUNT');
    expect(screen.getByText(/goes down by the amount you gave up/)).toBeInTheDocument();
  });

  /** A-11: the consequence line is programmatically associated with the
   * control it explains, not merely sitting under it. */
  it('associates the consequence text with the control it describes', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    const kind = screen.getByLabelText('What happened');
    expect(kind).toHaveAttribute('aria-describedby', 'credit-note-kind-consequence');
  });

  /** The reason is the only record of why the amount came off, so it is
   * mandatory rather than a nicety — a year from now it is the whole
   * explanation. */
  it('demands a reason', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    expect(screen.getByLabelText('Why')).toBeRequired();
    expect(screen.getByText(/only record of why the amount came off/)).toBeInTheDocument();
  });

  it('sends the amount, the kind and the reason', async () => {
    recordCreditNoteMock.mockResolvedValue({ id: 'cn-1', journalEntryId: 'entry-7' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Amount to take off'), '82500.00');
    await user.selectOptions(screen.getByLabelText('What happened'), 'BAD_DEBT_WRITE_OFF');
    await user.type(screen.getByLabelText('Why'), 'Chased four times, business has closed');
    await user.click(screen.getByRole('button', { name: 'Take this off the invoice' }));

    await waitFor(() =>
      expect(recordCreditNoteMock).toHaveBeenCalledWith('inv-1', {
        amount: '82500.00',
        kind: 'BAD_DEBT_WRITE_OFF',
        reason: 'Chased four times, business has closed',
      }),
    );
  });

  /** CP-01: the confirmation comes from the posted entry, never from the
   * form input — a credit note routes to a different account per kind, and
   * a confirmation built from the form could not tell the reader which. */
  it('hands the caller the posted entry', async () => {
    recordCreditNoteMock.mockResolvedValue({ id: 'cn-1', journalEntryId: 'entry-7' });
    const onPosted = vi.fn();
    const user = userEvent.setup();
    renderDialog(onPosted);

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Amount to take off'), '82500.00');
    await user.type(screen.getByLabelText('Why'), 'Business has closed');
    await user.click(screen.getByRole('button', { name: 'Take this off the invoice' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalledWith('entry-7'));
  });

  it('renders a refusal inline and keeps what was typed', async () => {
    recordCreditNoteMock.mockRejectedValue(
      new Error('A credit note cannot exceed what is outstanding'),
    );
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Amount to take off'), '99999.00');
    await user.type(screen.getByLabelText('Why'), 'Business has closed');
    await user.click(screen.getByRole('button', { name: 'Take this off the invoice' }));

    await waitFor(() => expect(screen.getByText("Couldn't record this")).toBeInTheDocument());
    expect(screen.getByLabelText('Amount to take off')).toHaveValue('99999.00');
  });

  /**
   * V-01, with one wrinkle worth stating: `tier1-terms.ts` allows the
   * singular phrase "credit note" and nothing else. The PLURAL would leak
   * the word `credit` on its own, because the allowance is spelled for the
   * phrase rather than for the word — so nothing user-facing here says
   * "credit notes", and this guard is what keeps it that way.
   */
  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('Issue a credit note')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
