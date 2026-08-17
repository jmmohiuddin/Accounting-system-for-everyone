import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { ClientPaymentForm } from './client-payment-form.js';

const { listMoneyAccountsMock, listAccountsMock, recordClientPaymentMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  recordClientPaymentMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    accountsApi: { listAccounts: listAccountsMock },
    journalApi: { recordClientPayment: recordClientPaymentMock },
  };
});

const MONEY_ACCOUNT: MoneyAccountDto = {
  id: 'ma1',
  type: 'BANK',
  name: 'Main Bank',
  balance: '0.00',
  archivedAt: null,
};
const REVENUE_ACCOUNT: AccountSummaryDto = {
  id: 'a1',
  code: '4100',
  name: 'Service Revenue',
  type: 'REVENUE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  systemRole: null,
  liquidityClass: null,
  incomeStatementClass: null,
  cashFlowClass: null,
  parentAccountId: null,
  isContra: false,
  contraOfAccountId: null,
  isSystem: false,
  normalBalance: 'DEBIT',
};

function postedEntry(): JournalEntryDto {
  return {
    id: 'je8',
    referenceNumber: 'JE-2026-000008',
    entryType: 'REVENUE',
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

describe('ClientPaymentForm', () => {
  it('submits client name, revenue category, amount, and Money Location', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listAccountsMock.mockResolvedValue([REVENUE_ACCOUNT]);
    recordClientPaymentMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(<ClientPaymentForm onPosted={onPosted} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Client name'), 'Northwind Co.');
    await user.selectOptions(screen.getByLabelText('Revenue category'), '4100');
    await user.selectOptions(screen.getByLabelText('Received into'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '4000');
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(recordClientPaymentMock.mock.calls[0]?.[0]).toEqual({
      clientName: 'Northwind Co.',
      revenueAccountCode: '4100',
      amount: '4000',
      moneyAccountId: 'ma1',
      entryDate: undefined,
    });
  });
});
