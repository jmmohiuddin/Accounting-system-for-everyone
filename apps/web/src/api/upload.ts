import { ApiError } from './errors.js';
import { buildQueryString, getAuthHooks, type RequestOptions } from './http.js';

/**
 * Multipart upload primitive. No current endpoint uses this yet
 * (apps/api has `@fastify/multipart` registered as infrastructure ahead
 * of need, same pattern as the dormant FiscalPeriod/Policy repositories)
 * — this exists so a future receipt/attachment feature is wiring, not a
 * new SDK layer. Deliberately bypasses `request()`'s JSON
 * `Content-Type: application/json` header (the browser sets the correct
 * multipart boundary itself when given a `FormData` body) but reuses the
 * same auth-header and error-parsing contract. Does not attempt the
 * 401-retry-once behavior `request()` has — an upload's `FormData` body
 * (open file streams) may not be safely re-sendable; a 401 on upload
 * surfaces immediately as an `ApiError` for the caller to handle.
 */
export async function apiUpload<T>(
  path: string,
  formData: FormData,
  options: Pick<RequestOptions, 'query' | 'signal'> = {},
): Promise<T> {
  const headers = new Headers();
  const token = getAuthHooks()?.getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
  const response = await fetch(`${baseUrl}${path}${buildQueryString(options.query)}`, {
    method: 'POST',
    headers,
    body: formData,
    signal: options.signal,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({
      error: { code: 'UNKNOWN_ERROR', message: response.statusText, requestId: '' },
    }));
    throw new ApiError(body, response.status);
  }
  return response.json() as Promise<T>;
}
