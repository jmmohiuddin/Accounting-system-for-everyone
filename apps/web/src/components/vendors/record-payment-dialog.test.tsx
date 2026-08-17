import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { RecordPaymentDialog } from './record-payment-dialog.js';

const { recordPaymentMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  recordPaymentMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    vendorDueApi: { recordPayment: recordPaymentMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <RecordPaymentDialog
              billId="bill-1"
              outstandingAmount="৳ 45,000.00"
              open
              onOpenChange={() => undefined}
            />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('RecordPaymentDialog', () => {
  /**
   * Unlike a receipt, this is an OUTFLOW: the Two-Check Rule (BR-19) can
   * genuinely refuse it if the chosen money location does not hold enough.
   * The dialog says so before the founder types, because a refusal that
   * arrives as a surprise reads as a bug rather than as the safeguard it
   * is.
   */
  it('warns that the money location can refuse the payment, before it is attempted', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('Record a Payment')).toBeInTheDocument());
    expect(screen.getByText(/Still owed: ৳ 45,000.00/)).toBeInTheDocument();
    expect(
      screen.getByText(/turned down if the Money Location you pick doesn't hold enough/),
    ).toBeInTheDocument();
  });

  /** F-01: "Paid from" — the direction is in the label, so a reader
   * cannot confuse this with the receipt dialog's "Received into". */
  it('names the money location by the direction money is moving', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    renderDialog();

    await waitFor(() => expect(screen.getByLabelText('Paid from')).toBeInTheDocument());
  });

  it('sends the amount and the money location it is paid from', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordPaymentMock.mockResolvedValue({ id: 'p-1', journalEntryId: 'e-1' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await user.type(screen.getByLabelText('Amount'), '45000.00');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() =>
      expect(recordPaymentMock).toHaveBeenCalledWith('bill-1', {
        amount: '45000.00',
        moneyAccountId: 'ma1',
      }),
    );
  });

  /**
   * §11.2: an error states what happened, why, and what to do — in the
   * backend's own plain words, rendered where they can be re-read (F-04),
   * never as a toast.
   */
  it('renders the Two-Check refusal inline, in the words the engine used', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordPaymentMock.mockRejectedValue(
      new Error('This would leave your cash drawer ৳ 2,300 short'),
    );
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await user.type(screen.getByLabelText('Amount'), '45000.00');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() =>
      expect(screen.getByText("Couldn't record this payment")).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Amount')).toHaveValue('45000.00');
  });

  /**
   * V-01. The success toast is the specific thing this guards: the toast
   * used to be where "ledger" would naturally go, because the sentence a
   * developer reaches for is "posted to the ledger". What the reader needs
   * is that the supplier now owes less.
   */
  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('Record a Payment')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
