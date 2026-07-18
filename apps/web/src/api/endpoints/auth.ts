import type { AuthTokensDto } from '@nfos/shared';
import { request } from '../http.js';

/** All three calls are `skipAuth: true` — login has no token to send yet,
 * and refresh/logout authenticate via the refresh token in the body, not
 * an Authorization header; attaching a possibly-stale access token here
 * (or letting a 401 trigger `onUnauthorized`) would be meaningless or
 * recursive. See src/auth/auth-context.tsx for how these compose into a
 * session. */

export function login(name: string, password: string): Promise<AuthTokensDto> {
  return request<AuthTokensDto>('/auth/login', {
    method: 'POST',
    body: { name, password },
    skipAuth: true,
  });
}

export function refresh(refreshToken: string): Promise<AuthTokensDto> {
  return request<AuthTokensDto>('/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
    skipAuth: true,
  });
}

export function logout(refreshToken: string): Promise<void> {
  return request<void>('/auth/logout', {
    method: 'POST',
    body: { refreshToken },
    skipAuth: true,
  });
}
