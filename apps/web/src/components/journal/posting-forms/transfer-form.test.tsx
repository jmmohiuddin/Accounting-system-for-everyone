import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { TransferForm } from './transfer-form.js';

const { listMoneyAccountsMock, recordTransferMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  recordTransferMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    journalApi: { recordTransfer: recordTransferMock },
  };
});

const ACCOUNTS: MoneyAccountDto[] = [
  { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
  { id: 'ma2', type: 'WALLET', name: 'Petty Cash', balance: '0.00', archivedAt: null },
];

function postedEntry(): JournalEntryDto {
  return {
    id: 'je3',
    referenceNumber: 'JE-2026-000003',
    entryType: 'TRANSFER',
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

describe('TransferForm', () => {
  it("the 'to' picker excludes whichever Money Location is currently selected as 'from'", async () => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    const user = userEvent.setup();
    renderWithProviders(<TransferForm onPosted={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByText('Main Bank').length).toBeGreaterThan(0));

    await user.selectOptions(screen.getByLabelText('From'), 'ma1');

    const toSelect = screen.getByLabelText('To');
    const toOptions = Array.from(toSelect.querySelectorAll('option')).map((o) => o.textContent);
    expect(toOptions).not.toContain('Main Bank');
    expect(toOptions).toContain('Petty Cash');
  });

  it('submits from/to/amount and calls onPosted on success', async () => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    recordTransferMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(<TransferForm onPosted={onPosted} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByText('Main Bank').length).toBeGreaterThan(0));

    await user.selectOptions(screen.getByLabelText('From'), 'ma1');
    await user.selectOptions(screen.getByLabelText('To'), 'ma2');
    await user.type(screen.getByLabelText('Amount'), '300');
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(recordTransferMock.mock.calls[0]?.[0]).toEqual({
      fromMoneyAccountId: 'ma1',
      toMoneyAccountId: 'ma2',
      amount: '300',
      entryDate: undefined,
    });
  });
});
