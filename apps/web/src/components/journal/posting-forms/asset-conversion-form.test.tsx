import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { AssetConversionForm } from './asset-conversion-form.js';

const { listMoneyAccountsMock, recordAssetConversionMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  recordAssetConversionMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    journalApi: { recordAssetConversion: recordAssetConversionMock },
  };
});

const MONEY_ACCOUNT: MoneyAccountDto = {
  id: 'ma1',
  type: 'BANK',
  name: 'Main Bank',
  balance: '0.00',
  archivedAt: null,
};

function postedEntry(): JournalEntryDto {
  return {
    id: 'je4',
    referenceNumber: 'JE-2026-000004',
    entryType: 'ASSET_CONVERSION',
    entryDate: '2026-01-01T00:00:00.000Z',
    serverCreatedAt: '2026-01-01T00:00:00.000Z',
    createdByFounderId: 'f1',
    reason: 'Laptop for the team',
    reversalOfEntryId: null,
    sourceEntryId: null,
    lines: [],
  };
}

describe('AssetConversionForm', () => {
  it('the description field is required — an asset conversion needs to say what was bought', () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    renderWithProviders(<AssetConversionForm onPosted={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText('What was bought')).toBeRequired();
  });

  it('submits amount, Money Location, and description; calls onPosted on success', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    recordAssetConversionMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(<AssetConversionForm onPosted={onPosted} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '1200');
    await user.type(screen.getByLabelText('What was bought'), 'Laptop for the team');
    await user.click(screen.getByRole('button', { name: 'Post entry' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(recordAssetConversionMock.mock.calls[0]?.[0]).toEqual({
      amount: '1200',
      moneyAccountId: 'ma1',
      entryDate: undefined,
      description: 'Laptop for the team',
    });
  });
});
