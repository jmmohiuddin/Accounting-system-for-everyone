import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { SubscriptionPaymentForm } from './subscription-payment-form.js';

const { listMoneyAccountsMock, listAccountsMock, recordSubscriptionPaymentMock } = vi.hoisted(
  () => ({
    listMoneyAccountsMock: vi.fn(),
    listAccountsMock: vi.fn(),
    recordSubscriptionPaymentMock: vi.fn(),
  }),
);
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    accountsApi: { listAccounts: listAccountsMock },
    journalApi: { recordSubscriptionPayment: recordSubscriptionPaymentMock },
  };
});

const MONEY_ACCOUNT: MoneyAccountDto = {
  id: 'ma1',
  type: 'BANK',
  name: 'Main Bank',
  balance: '0.00',
  archivedAt: null,
};
const CATEGORY: AccountSummaryDto = {
  id: 'a1',
  code: '6200',
  name: 'Tooling & Subscriptions',
  type: 'EXPENSE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
};

function postedEntry(): JournalEntryDto {
  return {
    id: 'je6',
    referenceNumber: 'JE-2026-000006',
    entryType: 'EXPENSE',
    entryDate: '2026-01-01T00:00:00.000Z',
    serverCreatedAt: '2026-01-01T00:00:00.000Z',
    createdByFounderId: 'f1',
    reason: null,
    reversalOfEntryId: null,
    sourceEntryId: null,
    lines: [],
  };
}

describe('SubscriptionPaymentForm', () => {
  it('the category field is optional (backend defaults to Tooling & Subscriptions)', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listAccountsMock.mockResolvedValue([CATEGORY]);
    recordSubscriptionPaymentMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(<SubscriptionPaymentForm onPosted={onPosted} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Subscription / tool name'), 'Figma');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '15.00');
    await user.click(screen.getByRole('button', { name: 'Post entry' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(recordSubscriptionPaymentMock.mock.calls[0]?.[0]).toEqual({
      subscriptionName: 'Figma',
      categoryAccountCode: undefined,
      amount: '15.00',
      moneyAccountId: 'ma1',
      entryDate: undefined,
    });
  });
});
