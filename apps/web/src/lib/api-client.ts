/**
 * Thin fetch wrapper — the ONLY place this app talks to the backend.
 * No business logic lives here (or anywhere in this app); it exists so
 * every request/response goes through one consistent path (auth header
 * attachment, and parsing the API's standard error contract from
 * apps/api/src/plugins/error-handler.ts).
 */

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

export class ApiError extends Error {
  code: string;
  requestId: string;
  details?: unknown;

  constructor(
    body: ApiErrorBody,
    public status: number,
  ) {
    super(body.error.message);
    this.code = body.error.code;
    this.requestId = body.error.requestId;
    this.details = body.error.details;
  }
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL;

let accessToken: string | null = null;

/** Phase 1's real auth flow will call this after login/refresh. */
export function setAccessToken(token: string | null) {
  accessToken = token;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const response = await fetch(`${BASE_URL}${path}`, { ...init, headers });

  if (!response.ok) {
    const body = (await response.json()) as ApiErrorBody;
    throw new ApiError(body, response.status);
  }

  return response.json() as Promise<T>;
}
