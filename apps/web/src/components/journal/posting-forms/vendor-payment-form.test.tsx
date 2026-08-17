import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { VendorPaymentForm } from './vendor-payment-form.js';

const { listMoneyAccountsMock, listAccountsMock, recordVendorPaymentMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  recordVendorPaymentMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    accountsApi: { listAccounts: listAccountsMock },
    journalApi: { recordVendorPayment: recordVendorPaymentMock },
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
  code: '6100',
  name: 'Contractors',
  type: 'EXPENSE',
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
    id: 'je7',
    referenceNumber: 'JE-2026-000007',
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

describe('VendorPaymentForm', () => {
  it('submits vendor name, category, amount, and Money Location', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listAccountsMock.mockResolvedValue([CATEGORY]);
    recordVendorPaymentMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(<VendorPaymentForm onPosted={onPosted} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Vendor name'), 'Acme Supplies');
    await user.selectOptions(screen.getByLabelText('Category'), '6100');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '250');
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(recordVendorPaymentMock.mock.calls[0]?.[0]).toEqual({
      vendorName: 'Acme Supplies',
      categoryAccountCode: '6100',
      amount: '250',
      moneyAccountId: 'ma1',
      entryDate: undefined,
    });
  });
});
