import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AuthTokensDto, FounderSummaryDto } from '@nfos/shared';
import { authApi, configureAuth, isAuthenticationError } from '@/api';
import { clearRefreshToken, loadRefreshToken, saveRefreshToken } from './session-storage.js';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

/** What `login()` resolved to: either a completed session, or — when the
 * founder has MFA enrolled (Architecture SEC-02) — a challenge the caller
 * must complete via `completeMfaLogin` before any session exists. */
export type LoginOutcome = { mfaRequired: true; mfaToken: string } | { mfaRequired: false };

export interface AuthContextValue {
  status: AuthStatus;
  founder: FounderSummaryDto | null;
  login: (name: string, password: string) => Promise<LoginOutcome>;
  /** Second step of an MFA-gated login: exchanges the challenge token +
   * TOTP code from `login()`'s `mfaRequired: true` result for a real
   * session. */
  completeMfaLogin: (mfaToken: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Owns the entire session lifecycle: login, logout, silent refresh on
 * token expiry (via the SDK's `onUnauthorized` hook), and session restore
 * on page load. The access token lives ONLY in a ref (never React state
 * that could end up serialized, never any Storage) — `founder`/`status`
 * are what components actually render against.
 *
 * Single-flight refresh: concurrent 401s from several in-flight requests
 * must trigger exactly one `/auth/refresh` call, not one per request.
 * `refreshInFlightRef` holds the shared promise; every caller of
 * `onUnauthorized` (however many arrive while a refresh is already
 * running) awaits the SAME promise instead of starting a new one.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const accessTokenRef = useRef<string | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  const refreshInFlightRef = useRef<Promise<string | null> | null>(null);

  const [status, setStatus] = useState<AuthStatus>('loading');
  const [founder, setFounder] = useState<FounderSummaryDto | null>(null);

  const applySession = useCallback((tokens: AuthTokensDto) => {
    accessTokenRef.current = tokens.accessToken;
    refreshTokenRef.current = tokens.refreshToken;
    saveRefreshToken(tokens.refreshToken);
    setFounder(tokens.founder);
    setStatus('authenticated');
  }, []);

  const clearSession = useCallback(() => {
    accessTokenRef.current = null;
    refreshTokenRef.current = null;
    clearRefreshToken();
    setFounder(null);
    setStatus('unauthenticated');
  }, []);

  const attemptRefresh = useCallback(async (): Promise<string | null> => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const currentRefreshToken = refreshTokenRef.current;
    if (!currentRefreshToken) {
      return null;
    }

    const promise = (async () => {
      try {
        const tokens = await authApi.refresh(currentRefreshToken);
        applySession(tokens);
        return tokens.accessToken;
      } catch {
        // Expired, revoked, or replayed — the session cannot be silently
        // restored. Sign out cleanly rather than leaving stale state.
        clearSession();
        return null;
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = promise;
    return promise;
  }, [applySession, clearSession]);

  // Register the SDK's auth hooks once. `getAccessToken` reads the ref
  // (always current, no stale-closure risk); `onUnauthorized` is the
  // single-flight refresh above.
  useEffect(() => {
    configureAuth({
      getAccessToken: () => accessTokenRef.current,
      onUnauthorized: attemptRefresh,
    });
    return () => configureAuth(null);
  }, [attemptRefresh]);

  // Session restore: on mount, a stored refresh token means silently
  // re-authenticate before rendering anything gated on auth status.
  useEffect(() => {
    const stored = loadRefreshToken();
    if (!stored) {
      setStatus('unauthenticated');
      return;
    }
    refreshTokenRef.current = stored;
    void attemptRefresh().then((token) => {
      if (!token) {
        setStatus('unauthenticated');
      }
    });
    // Deliberately runs once on mount only — attemptRefresh is stable
    // (useCallback with stable deps) and re-running this on every render
    // would re-attempt restore repeatedly.
  }, []);

  const login = useCallback(
    async (name: string, password: string): Promise<LoginOutcome> => {
      const result = await authApi.login(name, password);
      if (result.mfaRequired) {
        // No session yet — the caller (LoginPage) must collect a TOTP code
        // and call completeMfaLogin with this challenge token.
        return { mfaRequired: true, mfaToken: result.mfaToken };
      }
      applySession(result);
      return { mfaRequired: false };
    },
    [applySession],
  );

  const completeMfaLogin = useCallback(
    async (mfaToken: string, code: string) => {
      const tokens = await authApi.mfaLoginVerify(mfaToken, code);
      applySession(tokens);
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    const currentRefreshToken = refreshTokenRef.current;
    clearSession();
    if (currentRefreshToken) {
      // Best-effort revoke — the session is already cleared client-side
      // regardless of whether this network call succeeds.
      try {
        await authApi.logout(currentRefreshToken);
      } catch (error) {
        if (!isAuthenticationError(error)) {
          throw error;
        }
      }
    }
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, founder, login, completeMfaLogin, logout }),
    [status, founder, login, completeMfaLogin, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth() must be called within an <AuthProvider>');
  }
  return context;
}
