import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto, JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import {
  CapitalInvestmentForm,
  CapitalReturnForm,
  ProfitWithdrawalForm,
} from './equity-action-form.js';

const {
  listMoneyAccountsMock,
  listFoundersMock,
  investCapitalMock,
  returnCapitalMock,
  withdrawProfitMock,
} = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
  investCapitalMock: vi.fn(),
  returnCapitalMock: vi.fn(),
  withdrawProfitMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
    journalApi: {
      investCapital: investCapitalMock,
      returnCapital: returnCapitalMock,
      withdrawProfit: withdrawProfitMock,
    },
  };
});

const MONEY_ACCOUNT: MoneyAccountDto = {
  id: 'ma1',
  type: 'BANK',
  name: 'Main Bank',
  balance: '0.00',
  archivedAt: null,
};
const FOUNDER: FounderSummaryDto = { id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false };

function postedEntry(entryType: JournalEntryDto['entryType']): JournalEntryDto {
  return {
    id: 'je5',
    referenceNumber: 'JE-2026-000005',
    entryType,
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

async function submitEquityForm(moneyAccountLabel: string) {
  const user = userEvent.setup();
  await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
  await user.selectOptions(screen.getByLabelText('Founder'), 'f1');
  await user.selectOptions(screen.getByLabelText(moneyAccountLabel), 'ma1');
  await user.type(screen.getByLabelText('Amount'), '500');
  await user.click(screen.getByRole('button', { name: 'Record this' }));
}

describe('CapitalInvestmentForm', () => {
  it('submits founder, amount, and Money Location to investCapital', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listFoundersMock.mockResolvedValue([FOUNDER]);
    investCapitalMock.mockResolvedValue(postedEntry('CAPITAL_CONTRIBUTION'));
    const onPosted = vi.fn();

    renderWithProviders(<CapitalInvestmentForm onPosted={onPosted} onCancel={vi.fn()} />);
    await submitEquityForm('Invested into');

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(investCapitalMock.mock.calls[0]?.[0]).toEqual({
      founderId: 'f1',
      amount: '500',
      moneyAccountId: 'ma1',
      entryDate: undefined,
    });
  });
});

describe('CapitalReturnForm', () => {
  it('submits founder, amount, and Money Location to returnCapital', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listFoundersMock.mockResolvedValue([FOUNDER]);
    returnCapitalMock.mockResolvedValue(postedEntry('CAPITAL_RETURN'));
    const onPosted = vi.fn();

    renderWithProviders(<CapitalReturnForm onPosted={onPosted} onCancel={vi.fn()} />);
    await submitEquityForm('Paid from');

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(returnCapitalMock.mock.calls[0]?.[0]).toEqual({
      founderId: 'f1',
      amount: '500',
      moneyAccountId: 'ma1',
      entryDate: undefined,
    });
  });
});

describe('ProfitWithdrawalForm', () => {
  it('submits founder, amount, and Money Location to withdrawProfit', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listFoundersMock.mockResolvedValue([FOUNDER]);
    withdrawProfitMock.mockResolvedValue(postedEntry('PROFIT_WITHDRAWAL'));
    const onPosted = vi.fn();

    renderWithProviders(<ProfitWithdrawalForm onPosted={onPosted} onCancel={vi.fn()} />);
    await submitEquityForm('Paid from');

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(withdrawProfitMock.mock.calls[0]?.[0]).toEqual({
      founderId: 'f1',
      amount: '500',
      moneyAccountId: 'ma1',
      entryDate: undefined,
    });
  });
});
