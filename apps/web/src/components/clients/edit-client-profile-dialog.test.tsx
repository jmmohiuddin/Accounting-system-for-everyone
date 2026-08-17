import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ClientDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { EditClientProfileDialog } from './edit-client-profile-dialog.js';

const { updateClientMock } = vi.hoisted(() => ({ updateClientMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, clientDueApi: { updateClient: updateClientMock } };
});

function client(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: 'c-1',
    name: 'Rafiq Electronics',
    contactInfo: null,
    companyName: 'Rafiq Electronics Ltd',
    phone: '01711000000',
    email: null,
    address: null,
    logoUrl: null,
    notes: null,
    // The column default, and "no limit agreed" — so this fixture goes on
    // meaning "a client nobody has configured", which is what these tests
    // need it to be. `creditLimit: null` rather than omitted: null and
    // absent are different facts here, and the whole reason that column is
    // nullable is that "no limit agreed" and "a limit of zero, cash only"
    // must stay distinguishable.
    paymentTermDays: 15,
    creditLimit: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderDialog(subject = client(), onOpenChange = () => undefined) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <EditClientProfileDialog client={subject} open onOpenChange={onOpenChange} />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('EditClientProfileDialog', () => {
  /** An edit form opens holding what is already on file — anything else
   * turns "fix the phone number" into "retype the whole profile". */
  it('opens pre-filled with the client on file', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('Edit Client Profile')).toBeInTheDocument());
    expect(screen.getByLabelText('Name')).toHaveValue('Rafiq Electronics');
    expect(screen.getByLabelText('Company name')).toHaveValue('Rafiq Electronics Ltd');
    expect(screen.getByLabelText('Phone')).toHaveValue('01711000000');
    // A field with nothing on file opens empty, not holding the word
    // "null" — which is what happens when a nullable DTO field is dropped
    // straight into a controlled input.
    expect(screen.getByLabelText('Email')).toHaveValue('');
  });

  /**
   * The dialog is mounted once per page and re-pointed at whichever client
   * is being edited, so the form has to re-sync when that prop changes.
   * Without it, opening a second client's profile would show the first
   * one's details over the second one's name — and saving would overwrite
   * a real record with somebody else's data.
   */
  it('re-syncs when it is pointed at a different client', async () => {
    const view = renderDialog();

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Rafiq Electronics'));
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <NotificationProvider>
          <ModeProvider initialMode="SIMPLE">
            <MemoryRouter>
              <EditClientProfileDialog
                client={client({ id: 'c-2', name: 'Nusrat Traders', companyName: null })}
                open
                onOpenChange={() => undefined}
              />
            </MemoryRouter>
          </ModeProvider>
        </NotificationProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Nusrat Traders'));
    expect(screen.getByLabelText('Company name')).toHaveValue('');
  });

  it('sends only the client id and the edited fields, omitting the ones left blank', async () => {
    updateClientMock.mockResolvedValue(client());
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('Edit Client Profile')).toBeInTheDocument());
    await user.clear(screen.getByLabelText('Phone'));
    await user.type(screen.getByLabelText('Phone'), '01922000000');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(updateClientMock).toHaveBeenCalledWith('c-1', {
        name: 'Rafiq Electronics',
        companyName: 'Rafiq Electronics Ltd',
        phone: '01922000000',
        email: undefined,
        address: undefined,
        notes: undefined,
      }),
    );
  });

  it('renders a failure inline and stays open', async () => {
    updateClientMock.mockRejectedValue(new Error('Another client already uses that email'));
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(client(), onOpenChange);

    await waitFor(() => expect(screen.getByText('Edit Client Profile')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Email'), 'billing@rafiq.test');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(screen.getByText("Couldn't update this profile")).toBeInTheDocument(),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByLabelText('Email')).toHaveValue('billing@rafiq.test');
  });

  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('Edit Client Profile')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
