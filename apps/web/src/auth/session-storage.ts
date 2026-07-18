/**
 * Where the refresh token lives between page loads — the one deliberate
 * exception to "never persist a token client-side."
 *
 * Decision (see DECISIONS.md "Frontend token storage"): the access token
 * (a JWT) is NEVER persisted — memory only, gone on reload, per the
 * founder's explicit instruction. The refresh token is NOT a JWT (an
 * opaque 256-bit random, apps/api/src/services/auth-service/auth.service.ts)
 * and is stored in `sessionStorage`, not `localStorage`:
 *  - `sessionStorage` is cleared when the tab/window closes — it does not
 *    survive the way `localStorage` does, bounding an XSS token theft's
 *    useful lifetime to the open session.
 *  - It DOES survive a same-tab reload, which is what "session restore"
 *    (the founder's Phase 1E requirement) actually needs: on mount,
 *    AuthProvider reads this value and silently exchanges it for a fresh
 *    access token via `/auth/refresh` — the existing rotation flow,
 *    unchanged, not a new backend contract.
 * This is a considered tradeoff for a browser SPA with no server-rendered
 * session cookie, not an oversight — a cookie-based refresh flow (backend
 * setting an httpOnly cookie) would be strictly better, but would change
 * the `/auth/refresh` contract, which Phase 1E's stop conditions forbid.
 */

const REFRESH_TOKEN_KEY = 'nfos.refreshToken';

export function loadRefreshToken(): string | null {
  try {
    return sessionStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    // sessionStorage can throw in locked-down contexts (private mode,
    // some embedded webviews) — treat as "no stored session" rather than
    // crashing the app.
    return null;
  }
}

export function saveRefreshToken(token: string): void {
  try {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, token);
  } catch {
    // Best effort — a founder can still use the session for this tab
    // life; they just won't get silent restore on reload.
  }
}

export function clearRefreshToken(): void {
  try {
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // Nothing to do if storage is unavailable.
  }
}
