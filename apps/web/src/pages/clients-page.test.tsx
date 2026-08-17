import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ClientDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ClientsPage } from './clients-page.js';

const { listClientsMock, createClientMock } = vi.hoisted(() => ({
  listClientsMock: vi.fn(),
  createClientMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: { listClients: listClientsMock, createClient: createClientMock },
  };
});

function client(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: 'client-1',
    name: 'Acme Corp',
    contactInfo: null,
    companyName: null,
    phone: null,
    email: null,
    address: null,
    logoUrl: null,
    notes: null,
    paymentTermDays: 15,
    creditLimit: null,
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/clients']}>
          <ClientsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('ClientsPage', () => {
  it('shows the empty state when no clients exist yet', async () => {
    listClientsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No clients yet')).toBeInTheDocument());
  });

  it('lists every client with a link to its detail page', async () => {
    listClientsMock.mockResolvedValue([client(), client({ id: 'client-2', name: 'Beta LLC' })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Acme Corp' })).toHaveAttribute(
      'href',
      '/clients/client-1',
    );
    expect(screen.getByText('Beta LLC')).toBeInTheDocument();
  });

  it('shows an Archived badge for an archived client', async () => {
    listClientsMock.mockResolvedValue([client({ archivedAt: '2026-07-20T00:00:00.000Z' })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Archived')).toBeInTheDocument());
  });

  it('creating a client refreshes the list', async () => {
    listClientsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([client()]);
    createClientMock.mockResolvedValue(client());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No clients yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Client' })[0]!);
    await user.type(screen.getByLabelText('Name'), 'Acme Corp');
    await user.click(screen.getByRole('button', { name: 'Create Client' }));

    expect(createClientMock).toHaveBeenCalledWith({
      name: 'Acme Corp',
      companyName: undefined,
      phone: undefined,
      email: undefined,
      contactInfo: undefined,
    });
    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
  });
});
