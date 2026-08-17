import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { CreateClientDialog } from './create-client-dialog.js';

const { createClientMock } = vi.hoisted(() => ({ createClientMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, clientDueApi: { createClient: createClientMock } };
});

function renderDialog(onOpenChange = () => undefined) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <CreateClientDialog open onOpenChange={onOpenChange} />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('CreateClientDialog', () => {
  /**
   * F-05: only the name is genuinely required, and every other field says
   * "Optional" in its own placeholder rather than leaving the reader to
   * infer it from the absence of an asterisk. A form that looks like six
   * required fields is a form people put off filling in.
   */
  it('requires only a name and marks the rest optional', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Client')).toBeInTheDocument());
    expect(screen.getByLabelText('Name')).toBeRequired();
    for (const label of ['Company name', 'Phone', 'Email', 'Notes']) {
      expect(screen.getByLabelText(label)).not.toBeRequired();
    }
    expect(screen.getByLabelText('Company name')).toHaveAttribute('placeholder', 'Optional');
  });

  /** Empty optional fields are sent as `undefined`, not as `""`. An empty
   * string is a value the reader chose; an absent field is one they left
   * alone, and the two must not be stored identically. */
  it('omits the optional fields the user left alone rather than sending blanks', async () => {
    createClientMock.mockResolvedValue({ name: 'Rafiq Electronics' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Client')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Name'), 'Rafiq Electronics');
    await user.click(screen.getByRole('button', { name: 'Create Client' }));

    await waitFor(() =>
      expect(createClientMock).toHaveBeenCalledWith({
        name: 'Rafiq Electronics',
        companyName: undefined,
        phone: undefined,
        email: undefined,
        contactInfo: undefined,
      }),
    );
  });

  /** F-10: a form that failed to save preserves everything the user typed
   * — and it stays open, because closing it would throw the typing away
   * along with the error message explaining it. */
  it('stays open with everything typed when the save fails', async () => {
    createClientMock.mockRejectedValue(new Error('A client with that name already exists'));
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await waitFor(() => expect(screen.getByText('New Client')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Name'), 'Rafiq Electronics');
    await user.type(screen.getByLabelText('Email'), 'billing@rafiq.test');
    await user.click(screen.getByRole('button', { name: 'Create Client' }));

    await waitFor(() =>
      expect(screen.getByText("Couldn't create this client")).toBeInTheDocument(),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByLabelText('Name')).toHaveValue('Rafiq Electronics');
    expect(screen.getByLabelText('Email')).toHaveValue('billing@rafiq.test');
  });

  it('closes and clears itself once the client is created', async () => {
    createClientMock.mockResolvedValue({ name: 'Rafiq Electronics' });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await waitFor(() => expect(screen.getByText('New Client')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Name'), 'Rafiq Electronics');
    await user.click(screen.getByRole('button', { name: 'Create Client' }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.getByLabelText('Name')).toHaveValue('');
  });

  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Client')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
