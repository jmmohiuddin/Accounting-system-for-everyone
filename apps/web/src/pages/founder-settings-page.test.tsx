import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { FounderProfileDto, FounderSummaryDto } from '@nfos/shared';
import { FounderSettingsPage } from './founder-settings-page.js';

const { getFounderProfileMock, useAuthMock } = vi.hoisted(() => ({
  getFounderProfileMock: vi.fn(),
  useAuthMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, foundersApi: { getFounderProfile: getFounderProfileMock } };
});
vi.mock('@/auth', async () => {
  const actual = await vi.importActual<typeof import('@/auth')>('@/auth');
  return { ...actual, useAuth: useAuthMock };
});

const FOUNDER: FounderSummaryDto = { id: 'f1', name: 'Abul Bashar Maruf' };

function profile(overrides: Partial<FounderProfileDto> = {}): FounderProfileDto {
  return {
    founderId: 'f1',
    founderName: 'Abul Bashar Maruf',
    capitalBalance: '100000.00',
    profitShareBalance: '5000.00',
    totalEquity: '105000.00',
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings']}>
        <FounderSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('FounderSettingsPage', () => {
  it("renders the signed-in founder's name and equity figures", async () => {
    useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
    getFounderProfileMock.mockResolvedValue(profile());
    renderPage();

    await waitFor(() => expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument());
    expect(screen.getByText('৳100,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳5,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳105,000.00')).toBeInTheDocument();
  });

  it('fetches the profile for the currently signed-in founder, not a hardcoded id', async () => {
    useAuthMock.mockReturnValue({ founder: { id: 'f2', name: 'Mohiuddin R' }, logout: vi.fn() });
    getFounderProfileMock.mockResolvedValue(
      profile({ founderId: 'f2', founderName: 'Mohiuddin R' }),
    );
    renderPage();

    await waitFor(() => expect(getFounderProfileMock).toHaveBeenCalledWith('f2'));
  });

  it('shows an informational note that password changes are CLI-only, not a form', async () => {
    useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
    getFounderProfileMock.mockResolvedValue(profile());
    renderPage();

    await waitFor(() => expect(screen.getByText('Password changes')).toBeInTheDocument());
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /change password/i })).not.toBeInTheDocument();
  });

  it('Sign out calls the auth context logout()', async () => {
    const logout = vi.fn();
    useAuthMock.mockReturnValue({ founder: FOUNDER, logout });
    getFounderProfileMock.mockResolvedValue(profile());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(logout).toHaveBeenCalledOnce();
  });

  it('shows an error alert when the profile fails to load', async () => {
    useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
    const { ApiError } = await import('@/api');
    getFounderProfileMock.mockRejectedValue(
      new ApiError({ error: { code: 'INTERNAL', message: 'boom', requestId: 'r1' } }, 500),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});
