import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { RecordReceiptDialog } from './record-receipt-dialog.js';

const { recordReceiptMock, listMoneyAccountsMock, uploadDocumentMock } = vi.hoisted(() => ({
  recordReceiptMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
  uploadDocumentMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: { recordReceipt: recordReceiptMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    documentsApi: { uploadDocument: uploadDocumentMock },
  };
});

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function renderDialog(onPosted?: (id: string) => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <RecordReceiptDialog
              invoiceId="inv-1"
              outstandingAmount="৳ 1,050.00"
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

describe('RecordReceiptDialog', () => {
  /**
   * The one thing a founder needs before typing an amount is how much is
   * left. Making them close the dialog to check it is how a part-payment
   * gets recorded for the wrong figure.
   */
  it('states what is still unpaid before asking for an amount', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('Record a Receipt')).toBeInTheDocument());
    expect(screen.getByText(/Still unpaid: ৳ 1,050.00/)).toBeInTheDocument();
  });

  /** F-01: every field has a visible label — "Received into", not a
   * placeholder standing in for one. */
  it('labels the money location the receipt lands in', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    renderDialog();

    await waitFor(() => expect(screen.getByLabelText('Received into')).toBeInTheDocument());
    expect(screen.getByLabelText('Amount')).toBeRequired();
  });

  it('sends the amount and money location, leaving the optional fields undefined', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordReceiptMock.mockResolvedValue({ id: 'r-1', journalEntryId: 'e-1' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await user.type(screen.getByLabelText('Amount'), '600.00');
    await user.selectOptions(screen.getByLabelText('Received into'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Receipt' }));

    await waitFor(() =>
      expect(recordReceiptMock).toHaveBeenCalledWith('inv-1', {
        amount: '600.00',
        moneyAccountId: 'ma1',
        method: undefined,
        note: undefined,
      }),
    );
  });

  /**
   * CP-01: the confirmation is generated from the POSTED entry, never from
   * the form input. So the dialog hands its caller the entry id the server
   * returned — a confirmation built from what was typed is a confirmation
   * that can lie about what the engine actually did.
   */
  it('hands the caller the posted entry rather than announcing what was typed', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordReceiptMock.mockResolvedValue({ id: 'r-1', journalEntryId: 'entry-42' });
    const onPosted = vi.fn();
    const user = userEvent.setup();
    renderDialog(onPosted);

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await user.type(screen.getByLabelText('Amount'), '600.00');
    await user.selectOptions(screen.getByLabelText('Received into'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Receipt' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalledWith('entry-42'));
  });

  /** F-04/F-10: the backend's refusal renders inline where it can be
   * re-read, and the amount survives it. */
  it('renders a refusal inline and keeps the amount typed', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordReceiptMock.mockRejectedValue(new Error('A receipt cannot exceed what is outstanding'));
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await user.type(screen.getByLabelText('Amount'), '9999.00');
    await user.selectOptions(screen.getByLabelText('Received into'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Receipt' }));

    await waitFor(() =>
      expect(screen.getByText("Couldn't record this receipt")).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Amount')).toHaveValue('9999.00');
  });

  /** V-01: this dialog posts a real entry and never says so in those
   * words. What the reader needs is where the money landed. */
  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('Record a Receipt')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
