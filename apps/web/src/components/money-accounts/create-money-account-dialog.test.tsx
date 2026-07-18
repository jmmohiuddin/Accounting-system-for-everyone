import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { NotificationProvider } from '@/providers';
import { CreateMoneyAccountDialog } from './create-money-account-dialog.js';

const { createMoneyAccountMock } = vi.hoisted(() => ({ createMoneyAccountMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { createMoneyAccount: createMoneyAccountMock } };
});

function created(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Brac Bank', balance: '0.00', archivedAt: null };
}

function renderDialog(onOpenChange = vi.fn()) {
  return renderWithProviders(
    <NotificationProvider>
      <CreateMoneyAccountDialog open onOpenChange={onOpenChange} />
    </NotificationProvider>,
  );
}

describe('CreateMoneyAccountDialog', () => {
  it('submits the chosen type and entered name', async () => {
    createMoneyAccountMock.mockResolvedValue(created());
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await user.selectOptions(screen.getByLabelText('Type'), 'Bank');
    await user.type(screen.getByLabelText('Name'), 'Brac Bank');
    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(createMoneyAccountMock).toHaveBeenCalledWith({ type: 'BANK', name: 'Brac Bank' });
  });

  it("shows the backend's rejection message on failure", async () => {
    const { ApiError } = await import('@/api');
    createMoneyAccountMock.mockRejectedValue(
      new ApiError(
        { error: { code: 'VALIDATION_ERROR', message: 'Name too long', requestId: 'r1' } },
        400,
      ),
    );
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Name'), 'x');
    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    await waitFor(() => expect(screen.getByText('Name too long')).toBeInTheDocument());
  });

  it('calls onOpenChange(false) when Cancel is clicked', async () => {
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
