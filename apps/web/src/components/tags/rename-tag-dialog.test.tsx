import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TagDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { NotificationProvider } from '@/providers';
import { RenameTagDialog } from './rename-tag-dialog.js';

const { renameTagMock } = vi.hoisted(() => ({ renameTagMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, tagsApi: { renameTag: renameTagMock } };
});

const TAG: TagDto = { id: 't1', name: 'Old Name', archivedAt: null };

function renderDialog(onOpenChange = vi.fn()) {
  return renderWithProviders(
    <NotificationProvider>
      <RenameTagDialog tag={TAG} open onOpenChange={onOpenChange} />
    </NotificationProvider>,
  );
}

describe('RenameTagDialog', () => {
  it('submits the new name for the correct tag id', async () => {
    renameTagMock.mockResolvedValue({ ...TAG, name: 'New Name' });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, 'New Name');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(renameTagMock).toHaveBeenCalledWith('t1', 'New Name');
  });

  it("shows the backend's rejection message on failure", async () => {
    const { ApiError } = await import('@/api');
    renameTagMock.mockRejectedValue(
      new ApiError({ error: { code: 'CONFLICT', message: 'Name taken', requestId: 'r1' } }, 409),
    );
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('Name taken')).toBeInTheDocument());
  });

  it('calls onOpenChange(false) when Cancel is clicked', async () => {
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
