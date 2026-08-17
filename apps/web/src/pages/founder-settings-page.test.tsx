import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FounderProfileDto, FounderSummaryDto } from '@nfos/shared';
import { FounderSettingsPage } from './founder-settings-page.js';

const {
  getFounderProfileMock,
  getFounderMock,
  mfaEnrollStartMock,
  mfaEnrollVerifyMock,
  mfaDisableMock,
  useAuthMock,
} = vi.hoisted(() => ({
  getFounderProfileMock: vi.fn(),
  getFounderMock: vi.fn(),
  mfaEnrollStartMock: vi.fn(),
  mfaEnrollVerifyMock: vi.fn(),
  mfaDisableMock: vi.fn(),
  useAuthMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    foundersApi: { getFounderProfile: getFounderProfileMock, getFounder: getFounderMock },
    authApi: {
      mfaEnrollStart: mfaEnrollStartMock,
      mfaEnrollVerify: mfaEnrollVerifyMock,
      mfaDisable: mfaDisableMock,
    },
  };
});
vi.mock('@/auth', async () => {
  const actual = await vi.importActual<typeof import('@/auth')>('@/auth');
  return { ...actual, useAuth: useAuthMock };
});
// qrcode's toDataURL relies on a real <canvas>, which jsdom doesn't
// implement — irrelevant to what these tests verify (the enrollment flow
// and its data, not pixel output), so it's stubbed.
vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;fake') },
}));

const FOUNDER: FounderSummaryDto = { id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false };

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
  beforeEach(() => {
    getFounderMock.mockReset().mockResolvedValue(FOUNDER);
    mfaEnrollStartMock.mockReset();
    mfaEnrollVerifyMock.mockReset();
    mfaDisableMock.mockReset();
  });

  it("renders the signed-in founder's name and equity figures", async () => {
    useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
    getFounderProfileMock.mockResolvedValue(profile());
    renderPage();

    await waitFor(() => expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument());
    expect(screen.getByText('৳ 1,00,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 5,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 1,05,000.00')).toBeInTheDocument();
  });

  it('fetches the profile for the currently signed-in founder, not a hardcoded id', async () => {
    useAuthMock.mockReturnValue({
      founder: { id: 'f2', name: 'Mohiuddin R', mfaEnabled: false },
      logout: vi.fn(),
    });
    getFounderProfileMock.mockResolvedValue(
      profile({ founderId: 'f2', founderName: 'Mohiuddin R' }),
    );
    getFounderMock.mockResolvedValue({ id: 'f2', name: 'Mohiuddin R', mfaEnabled: false });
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

  describe('two-factor authentication', () => {
    it('shows "Not set up" and an enroll button when MFA is disabled', async () => {
      useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
      getFounderProfileMock.mockResolvedValue(profile());
      renderPage();

      await waitFor(() => expect(screen.getByText('Not set up')).toBeInTheDocument());
      expect(
        screen.getByRole('button', { name: 'Set up two-factor authentication' }),
      ).toBeInTheDocument();
    });

    it('enrolling shows the QR code and secret, and confirming with the wrong code surfaces the backend error', async () => {
      useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
      getFounderProfileMock.mockResolvedValue(profile());
      mfaEnrollStartMock.mockResolvedValue({
        secret: 'JBSWY3DPEHPK3PXP',
        otpauthUrl: 'otpauth://totp/Nimikh%20FOS:Abul%20Bashar%20Maruf?secret=JBSWY3DPEHPK3PXP',
      });
      const { ApiError } = await import('@/api');
      mfaEnrollVerifyMock.mockRejectedValue(
        new ApiError(
          {
            error: {
              code: 'AUTHENTICATION_ERROR',
              message: 'Invalid authentication code',
              requestId: 'r1',
            },
          },
          401,
        ),
      );
      const user = userEvent.setup();
      renderPage();

      await user.click(
        await screen.findByRole('button', { name: 'Set up two-factor authentication' }),
      );
      await waitFor(() =>
        expect(screen.getByAltText('Two-factor authentication QR code')).toBeInTheDocument(),
      );
      expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();

      await user.type(screen.getByLabelText('6-digit code'), '000000');
      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(screen.getByText('Invalid authentication code')).toBeInTheDocument(),
      );
      expect(mfaEnrollVerifyMock).toHaveBeenCalledWith('000000');
      // Still mid-enrollment — a failed confirmation doesn't discard the flow.
      expect(screen.getByAltText('Two-factor authentication QR code')).toBeInTheDocument();
    });

    it('shows "Enabled" and a disable form (password + code) when MFA is on', async () => {
      useAuthMock.mockReturnValue({ founder: FOUNDER, logout: vi.fn() });
      getFounderProfileMock.mockResolvedValue(profile());
      getFounderMock.mockResolvedValue({ ...FOUNDER, mfaEnabled: true });
      mfaDisableMock.mockResolvedValue(undefined);
      const user = userEvent.setup();
      renderPage();

      await waitFor(() => expect(screen.getByText('Enabled')).toBeInTheDocument());
      expect(
        screen.queryByRole('button', { name: 'Set up two-factor authentication' }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Disable two-factor authentication' }));
      await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
      await user.type(screen.getByLabelText('6-digit code'), '654321');
      await user.click(screen.getByRole('button', { name: 'Disable' }));

      await waitFor(() =>
        expect(mfaDisableMock).toHaveBeenCalledWith('correct-horse-battery-staple', '654321'),
      );
    });
  });
});
