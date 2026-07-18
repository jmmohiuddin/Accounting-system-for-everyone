import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors.js';
import { buildQueryString, configureAuth, request } from './http.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('buildQueryString', () => {
  it('omits undefined values and returns empty for no query', () => {
    expect(buildQueryString()).toBe('');
    expect(buildQueryString({})).toBe('');
    expect(buildQueryString({ a: undefined })).toBe('');
  });

  it('serializes primitives', () => {
    expect(buildQueryString({ limit: 20, includeArchived: true, cursor: 'abc' })).toBe(
      '?limit=20&includeArchived=true&cursor=abc',
    );
  });
});

describe('request()', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    configureAuth(null);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses a successful JSON response as the typed body', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ status: 'ok' }));
    const result = await request<{ status: string }>('/health');
    expect(result).toEqual({ status: 'ok' });
  });

  it('returns undefined for a 204 with no body', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));
    const result = await request<void>('/money-accounts/x/archive', { method: 'POST' });
    expect(result).toBeUndefined();
  });

  it('throws ApiError with the parsed backend error shape on failure', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Founder x does not exist', requestId: 'r1' } },
        404,
      ),
    );
    await expect(request('/founders/x')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
      requestId: 'r1',
      message: 'Founder x does not exist',
    });
  });

  it('never attaches an Authorization header when skipAuth is set, even with a token configured', async () => {
    configureAuth({ getAccessToken: () => 'secret-token', onUnauthorized: vi.fn() });
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({}));
    await request('/auth/login', { method: 'POST', body: {}, skipAuth: true });

    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    const headers = new Headers(init?.headers);
    expect(headers.has('authorization')).toBe(false);
  });

  it('attaches the Bearer token from the configured auth hook', async () => {
    configureAuth({ getAccessToken: () => 'my-token', onUnauthorized: vi.fn() });
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({}));
    await request('/founders');

    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer my-token');
  });

  it('on a 401, calls onUnauthorized exactly once and retries exactly once with the new token', async () => {
    const onUnauthorized = vi.fn().mockResolvedValue('refreshed-token');
    let tokenInUse = 'stale-token';
    configureAuth({ getAccessToken: () => tokenInUse, onUnauthorized });

    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'AUTHENTICATION_ERROR', message: 'expired', requestId: 'r' } },
          401,
        ),
      )
      .mockImplementationOnce(async () => {
        tokenInUse = 'refreshed-token';
        return jsonResponse({ ok: true });
      });

    const result = await request<{ ok: boolean }>('/founders');

    expect(onUnauthorized).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: true });
  });

  it('a second consecutive 401 after refresh surfaces as ApiError, never an infinite retry loop', async () => {
    const onUnauthorized = vi.fn().mockResolvedValue('refreshed-token');
    configureAuth({ getAccessToken: () => 'token', onUnauthorized });

    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(
        { error: { code: 'AUTHENTICATION_ERROR', message: 'still bad', requestId: 'r' } },
        401,
      ),
    );

    await expect(request('/founders')).rejects.toBeInstanceOf(ApiError);
    expect(fetch).toHaveBeenCalledTimes(2); // original + exactly one retry
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('a failed refresh (onUnauthorized resolves null) does not retry, surfaces the original 401', async () => {
    const onUnauthorized = vi.fn().mockResolvedValue(null);
    configureAuth({ getAccessToken: () => 'token', onUnauthorized });

    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(
        { error: { code: 'AUTHENTICATION_ERROR', message: 'expired', requestId: 'r' } },
        401,
      ),
    );

    await expect(request('/founders')).rejects.toMatchObject({ status: 401 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
