import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TagDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { NotificationProvider } from '@/providers';
import { CreateTagDialog } from './create-tag-dialog.js';

const { createTagMock } = vi.hoisted(() => ({ createTagMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, tagsApi: { createTag: createTagMock } };
});

function created(): TagDto {
  return { id: 't1', name: 'Marketing', archivedAt: null };
}

function renderDialog(onOpenChange = vi.fn()) {
  return renderWithProviders(
    <NotificationProvider>
      <CreateTagDialog open onOpenChange={onOpenChange} />
    </NotificationProvider>,
  );
}

describe('CreateTagDialog', () => {
  it('submits the entered name', async () => {
    createTagMock.mockResolvedValue(created());
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await user.type(screen.getByLabelText('Name'), 'Marketing');
    await user.click(screen.getByRole('button', { name: 'Create Tag' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(createTagMock).toHaveBeenCalledWith('Marketing');
  });

  it("shows the backend's rejection message on a duplicate name", async () => {
    const { ApiError } = await import('@/api');
    createTagMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'CONFLICT',
            message: 'A tag named "Marketing" already exists',
            requestId: 'r1',
          },
        },
        409,
      ),
    );
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Name'), 'Marketing');
    await user.click(screen.getByRole('button', { name: 'Create Tag' }));

    await waitFor(() =>
      expect(screen.getByText('A tag named "Marketing" already exists')).toBeInTheDocument(),
    );
  });

  it('calls onOpenChange(false) when Cancel is clicked', async () => {
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
