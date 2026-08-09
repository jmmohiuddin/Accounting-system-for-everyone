import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { LoginPage } from './login-page.js';

const { useAuthMock, useThemeMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/auth', async () => {
  const actual = await vi.importActual<typeof import('@/auth')>('@/auth');
  return { ...actual, useAuth: useAuthMock };
});
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <LoginPage />
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
  it('a plain (non-MFA) login goes straight through, no code prompt', async () => {
    const login = vi.fn().mockResolvedValue({ mfaRequired: false });
    useAuthMock.mockReturnValue({
      status: 'unauthenticated',
      founder: null,
      login,
      completeMfaLogin: vi.fn(),
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Name'), 'Abul Bashar Maruf');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() =>
      expect(login).toHaveBeenCalledWith('Abul Bashar Maruf', 'correct-horse-battery-staple'),
    );
    expect(screen.queryByLabelText('Authentication code')).not.toBeInTheDocument();
  });

  it('an MFA-required login swaps the form for a code prompt, then completes via completeMfaLogin', async () => {
    const login = vi.fn().mockResolvedValue({ mfaRequired: true, mfaToken: 'mfa-token-1' });
    const completeMfaLogin = vi.fn().mockResolvedValue(undefined);
    useAuthMock.mockReturnValue({
      status: 'unauthenticated',
      founder: null,
      login,
      completeMfaLogin,
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Name'), 'Abul Bashar Maruf');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(screen.getByLabelText('Authentication code')).toBeInTheDocument());
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Authentication code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));

    await waitFor(() => expect(completeMfaLogin).toHaveBeenCalledWith('mfa-token-1', '123456'));
  });

  it('"Back to sign in" from the code step returns to the password form', async () => {
    const login = vi.fn().mockResolvedValue({ mfaRequired: true, mfaToken: 'mfa-token-1' });
    useAuthMock.mockReturnValue({
      status: 'unauthenticated',
      founder: null,
      login,
      completeMfaLogin: vi.fn(),
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Name'), 'Abul Bashar Maruf');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByLabelText('Authentication code')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('shows the backend rejection message verbatim on a failed password step', async () => {
    const { ApiError } = await import('@/api');
    const login = vi.fn().mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'AUTHENTICATION_ERROR',
            message: 'Invalid founder name or password',
            requestId: 'r1',
          },
        },
        401,
      ),
    );
    useAuthMock.mockReturnValue({
      status: 'unauthenticated',
      founder: null,
      login,
      completeMfaLogin: vi.fn(),
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Name'), 'Abul Bashar Maruf');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() =>
      expect(screen.getByText('Invalid founder name or password')).toBeInTheDocument(),
    );
  });
});
