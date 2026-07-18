import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { NotificationProvider } from '@/providers';
import { RenameMoneyAccountDialog } from './rename-money-account-dialog.js';

const { renameMoneyAccountMock } = vi.hoisted(() => ({ renameMoneyAccountMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { renameMoneyAccount: renameMoneyAccountMock } };
});

function account(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Old Name', balance: '500.00', archivedAt: null };
}

function renderDialog(onOpenChange = vi.fn()) {
  return renderWithProviders(
    <NotificationProvider>
      <RenameMoneyAccountDialog account={account()} open onOpenChange={onOpenChange} />
    </NotificationProvider>,
  );
}

describe('RenameMoneyAccountDialog', () => {
  it('pre-fills the current name', () => {
    renderDialog();
    expect(screen.getByLabelText('Name')).toHaveValue('Old Name');
  });

  it('submits the new name for the correct account id', async () => {
    renameMoneyAccountMock.mockResolvedValue({ ...account(), name: 'New Name' });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, 'New Name');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(renameMoneyAccountMock).toHaveBeenCalledWith('ma1', 'New Name');
  });

  it("shows the backend's rejection message on failure", async () => {
    const { ApiError } = await import('@/api');
    renameMoneyAccountMock.mockRejectedValue(
      new ApiError(
        { error: { code: 'NOT_FOUND', message: 'Account not found', requestId: 'r1' } },
        404,
      ),
    );
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('Account not found')).toBeInTheDocument());
  });
});
