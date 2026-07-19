import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { TagDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { TagsPage } from './tags-page.js';

const { listTagsMock, archiveTagMock } = vi.hoisted(() => ({
  listTagsMock: vi.fn(),
  archiveTagMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    tagsApi: { listTags: listTagsMock, archiveTag: archiveTagMock },
  };
});

function tag(overrides: Partial<TagDto> = {}): TagDto {
  return { id: 't1', name: 'Marketing', archivedAt: null, ...overrides };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/tags']}>
          <TagsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('TagsPage', () => {
  it('renders a row per tag once the list resolves', async () => {
    listTagsMock.mockResolvedValue([tag()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Marketing')).toBeInTheDocument());
  });

  it('shows the empty state when there are no tags at all', async () => {
    listTagsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No tags yet')).toBeInTheDocument());
  });

  it('shows both active and archived tags with their status badge (no separate filter)', async () => {
    listTagsMock.mockResolvedValue([
      tag(),
      tag({ id: 't2', name: 'Old Tag', archivedAt: '2026-01-01T00:00:00.000Z' }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Marketing')).toBeInTheDocument());
    expect(screen.getByText('Old Tag')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });

  it('opens the Create dialog from the New Tag button', async () => {
    listTagsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No tags yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Tag' })[0]!);

    expect(screen.getByRole('button', { name: 'Create Tag' })).toBeInTheDocument();
  });

  it('archiving a tag calls the API and shows a confirmation dialog first', async () => {
    listTagsMock.mockResolvedValue([tag()]);
    archiveTagMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Marketing')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Archive' }));

    expect(screen.getByText('Archive this tag?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archive tag' }));

    await waitFor(() => expect(archiveTagMock).toHaveBeenCalledWith('t1'));
  });
});
