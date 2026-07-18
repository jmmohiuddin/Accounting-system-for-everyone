import type { ErrorResponseDto } from '@nfos/shared';
import { ApiError } from './errors.js';

/**
 * The request wrapper — the ONLY place this app calls `fetch()`. Every
 * typed SDK function in `src/api/endpoints/` is built on `request()`;
 * nothing else in the app is allowed to construct a URL or call `fetch`
 * directly (Phase 1E platform rule).
 *
 * Auth is deliberately NOT hard-wired here: `http.ts` has no idea what an
 * access token or a refresh flow is. `configureAuth()` lets the auth layer
 * (src/auth/) register two hooks at app startup — `getAccessToken` (attach
 * a Bearer header when one exists) and `onUnauthorized` (called on a 401
 * from a request that HAD a token attached; returns the new token, or null
 * if the session could not be restored). This keeps the dependency
 * direction one-way (auth depends on http, never the reverse) and puts
 * refresh-request deduplication where the refresh-token state actually
 * lives — see src/auth/auth-context.tsx.
 */

export interface AuthHooks {
  getAccessToken: () => string | null;
  onUnauthorized: () => Promise<string | null>;
}

let authHooks: AuthHooks | null = null;

export function configureAuth(hooks: AuthHooks | null): void {
  authHooks = hooks;
}

/** Exposed for upload.ts, which needs the raw access token for a
 * multipart request but can't route it through `request()` (that
 * function forces a JSON `Content-Type`, which is wrong for `FormData`). */
export function getAuthHooks(): AuthHooks | null {
  return authHooks;
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  /** Skip Bearer-header attachment and the 401-retry loop entirely — for
   * the auth endpoints themselves (login never has a token; refresh/logout
   * authenticate via the refresh token in the body, not a header), where
   * attaching a possibly-stale access token or retrying via
   * `onUnauthorized` would be meaningless or recursive. */
  skipAuth?: boolean;
  signal?: AbortSignal;
}

export function buildQueryString(query?: RequestOptions['query']): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

async function parseErrorBody(response: Response): Promise<ErrorResponseDto> {
  try {
    return (await response.json()) as ErrorResponseDto;
  } catch {
    // A non-JSON error body (e.g. a proxy/edge failure) — synthesize a
    // shape callers can still handle uniformly.
    return {
      error: {
        code: 'UNKNOWN_ERROR',
        message: response.statusText || 'Request failed',
        requestId: response.headers.get('x-request-id') ?? '',
      },
    };
  }
}

async function performFetch(path: string, options: RequestOptions): Promise<Response> {
  const headers = new Headers();
  const hasBody = options.body !== undefined;
  if (hasBody) {
    headers.set('Content-Type', 'application/json');
  }

  if (!options.skipAuth) {
    const token = authHooks?.getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  return fetch(`${BASE_URL}${path}${buildQueryString(options.query)}`, {
    method: options.method ?? 'GET',
    headers,
    body: hasBody ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
}

/**
 * Issues one API request and returns the parsed JSON body, typed `T`.
 * On a 401 from an authenticated request, attempts exactly one silent
 * refresh-and-retry via `onUnauthorized`; a second 401 (or a failed
 * refresh) surfaces as a normal `ApiError` — callers never see a retry
 * loop.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response = await performFetch(path, options);

  if (response.status === 401 && !options.skipAuth && authHooks) {
    const newToken = await authHooks.onUnauthorized();
    if (newToken) {
      response = await performFetch(path, options);
    }
  }

  if (!response.ok) {
    throw new ApiError(await parseErrorBody(response), response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}
