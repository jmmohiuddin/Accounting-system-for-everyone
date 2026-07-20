import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthTokensDto, FullLoginDto } from '@nfos/shared';
import { AuthProvider, useAuth } from './auth-context.js';

const { loginMock, mfaLoginVerifyMock, refreshMock, logoutMock } = vi.hoisted(() => ({
  loginMock: vi.fn(),
  mfaLoginVerifyMock: vi.fn(),
  refreshMock: vi.fn(),
  logoutMock: vi.fn(),
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    authApi: {
      login: loginMock,
      mfaLoginVerify: mfaLoginVerifyMock,
      refresh: refreshMock,
      logout: logoutMock,
    },
  };
});

function tokens(overrides: Partial<AuthTokensDto> = {}): AuthTokensDto {
  return {
    tokenType: 'Bearer',
    accessToken: 'access-1',
    expiresIn: 900,
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: new Date(Date.now() + 1000).toISOString(),
    founder: { id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false },
    ...overrides,
  };
}

function fullLogin(overrides: Partial<AuthTokensDto> = {}): FullLoginDto {
  return { mfaRequired: false, ...tokens(overrides) };
}

function Probe() {
  const { status, founder, login, completeMfaLogin, logout } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="founder">{founder?.name ?? 'none'}</span>
      <button onClick={() => void login('Abul Bashar Maruf', 'password')}>login</button>
      <button onClick={() => void completeMfaLogin('mfa-token-1', '123456')}>verify-mfa</button>
      <button onClick={() => void logout()}>logout</button>
    </div>
  );
}

describe('AuthProvider', () => {
  beforeEach(() => {
    sessionStorage.clear();
    loginMock.mockReset();
    mfaLoginVerifyMock.mockReset();
    refreshMock.mockReset();
    logoutMock.mockReset();
  });
  afterEach(() => {
    sessionStorage.clear();
  });

  it('starts unauthenticated with no stored session, then logs in successfully', async () => {
    const user = userEvent.setup();
    loginMock.mockResolvedValue(fullLogin());

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));

    await user.click(screen.getByText('login'));

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    expect(screen.getByTestId('founder')).toHaveTextContent('Abul Bashar Maruf');
    expect(sessionStorage.getItem('nfos.refreshToken')).toBe('refresh-1');
  });

  it('MFA-gated login: password alone does not establish a session, completeMfaLogin does', async () => {
    const user = userEvent.setup();
    loginMock.mockResolvedValue({ mfaRequired: true, mfaToken: 'mfa-token-1', expiresIn: 300 });
    mfaLoginVerifyMock.mockResolvedValue(
      tokens({ founder: { id: 'f1', name: 'Mohiuddin R', mfaEnabled: true } }),
    );

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));

    await user.click(screen.getByText('login'));
    // Password alone was enough to satisfy the mock, but MFA is required —
    // status must stay unauthenticated, no session applied.
    await waitFor(() => expect(loginMock).toHaveBeenCalled());
    expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated');

    await user.click(screen.getByText('verify-mfa'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    expect(mfaLoginVerifyMock).toHaveBeenCalledWith('mfa-token-1', '123456');
    expect(screen.getByTestId('founder')).toHaveTextContent('Mohiuddin R');
  });

  it('session restore: a stored refresh token silently re-authenticates on mount', async () => {
    sessionStorage.setItem('nfos.refreshToken', 'stored-refresh');
    refreshMock.mockResolvedValue(
      tokens({ founder: { id: 'f1', name: 'Mohiuddin R', mfaEnabled: false } }),
    );

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    expect(refreshMock).toHaveBeenCalledWith('stored-refresh');
    expect(screen.getByTestId('founder')).toHaveTextContent('Mohiuddin R');
  });

  it('session restore: an invalid/expired stored token clears storage and lands unauthenticated', async () => {
    sessionStorage.setItem('nfos.refreshToken', 'dead-refresh');
    refreshMock.mockRejectedValue(new Error('expired'));

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(sessionStorage.getItem('nfos.refreshToken')).toBeNull();
  });

  it('logout clears session state and storage, and calls the API best-effort', async () => {
    const user = userEvent.setup();
    loginMock.mockResolvedValue(fullLogin());
    logoutMock.mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    await user.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));

    await user.click(screen.getByText('logout'));

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(sessionStorage.getItem('nfos.refreshToken')).toBeNull();
    expect(logoutMock).toHaveBeenCalledWith('refresh-1');
  });

  it('single-flight refresh: three concurrent 401s trigger exactly one /auth/refresh call', async () => {
    const user = userEvent.setup();
    loginMock.mockResolvedValue(fullLogin());

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    await user.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));

    // Now exercise the hook AuthProvider registered with the SDK: three
    // requests all get a 401 concurrently, each independently triggers
    // http.ts's onUnauthorized() -- dedup must collapse them into ONE
    // actual /auth/refresh call, per Phase 1E's explicit requirement.
    let resolveRefresh!: (t: AuthTokensDto) => void;
    refreshMock.mockReturnValueOnce(
      new Promise<AuthTokensDto>((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'AUTHENTICATION_ERROR', message: 'x', requestId: 'r' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const { request } = await import('@/api/http.js');
    const results = await act(async () => {
      const p1 = request('/founders').catch(() => 'rejected');
      const p2 = request('/journal').catch(() => 'rejected');
      const p3 = request('/timeline').catch(() => 'rejected');
      resolveRefresh(tokens({ accessToken: 'new-access' }));
      return Promise.all([p1, p2, p3]);
    });

    expect(refreshMock).toHaveBeenCalledTimes(1);
    // Each request retried once with the fresh token and STILL got a 401
    // from the stubbed fetch (it always returns 401) -- that's fine, the
    // point under test is the single refresh call, not the retry outcome.
    expect(results).toEqual(['rejected', 'rejected', 'rejected']);

    vi.unstubAllGlobals();
  });
});
