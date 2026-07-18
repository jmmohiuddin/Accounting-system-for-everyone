import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authService, ttlToMs } from '../services/auth-service/auth.service.js';
import { founderService } from '../services/founder-service/founder.service.js';

/**
 * Founder authentication endpoints. Controller responsibilities only:
 * validate, call the Auth Service, sign/return tokens. Every RULE
 * (credential checking, rotation, replay handling) lives in the service.
 *
 * JWT signing happens here — not in the service — because the JWT
 * instance is Fastify plumbing (plugins/jwt.ts) and the Auth Service is
 * deliberately framework-free.
 *
 * Login carries its own, much stricter rate limit than the global one:
 * five attempts a minute is generous for two founders and hostile to a
 * password-guessing loop.
 */

const LoginBody = z.object({
  name: z.string().min(1).max(200),
  password: z.string().min(1).max(1024),
});

const RefreshBody = z.object({
  refreshToken: z.string().min(1).max(2048),
});

const TokensResponse = z.object({
  tokenType: z.literal('Bearer'),
  accessToken: z.string(),
  expiresIn: z.number().int(),
  refreshToken: z.string(),
  refreshTokenExpiresAt: z.string(),
  founder: z.object({ id: z.string(), name: z.string() }),
});

export default async function authRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const accessTtlSeconds = Math.floor(ttlToMs(env.JWT_ACCESS_TTL) / 1000);

  r.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Founder login',
        body: LoginBody,
        response: { 200: TokensResponse },
      },
    },
    async (request) => {
      const founder = await authService.verifyCredentials(request.body.name, request.body.password);
      const refresh = await authService.issueRefreshToken(founder.id);
      const accessToken = app.jwt.sign({ founderId: founder.id, mfaVerified: false });

      request.log.info({ founderId: founder.id }, 'founder logged in');
      return {
        tokenType: 'Bearer' as const,
        accessToken,
        expiresIn: accessTtlSeconds,
        refreshToken: refresh.token,
        refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
        founder: { id: founder.id, name: founder.name },
      };
    },
  );

  r.post(
    '/auth/refresh',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Rotate a refresh token and mint a new access token',
        body: RefreshBody,
        response: { 200: TokensResponse },
      },
    },
    async (request) => {
      const rotated = await authService.rotateRefreshToken(request.body.refreshToken);
      // The service guarantees rotated.founderId names a real founder (the
      // token row has a FK to it); look the name up for the response body.
      const accessToken = app.jwt.sign({ founderId: rotated.founderId, mfaVerified: false });
      const founder = await founderService.getFounderById(rotated.founderId);

      return {
        tokenType: 'Bearer' as const,
        accessToken,
        expiresIn: accessTtlSeconds,
        refreshToken: rotated.token,
        refreshTokenExpiresAt: rotated.expiresAt.toISOString(),
        founder,
      };
    },
  );

  r.post(
    '/auth/logout',
    {
      schema: {
        tags: ['auth'],
        summary: 'Revoke a refresh token (logout)',
        body: RefreshBody,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await authService.revokeRefreshToken(request.body.refreshToken);
      return reply.status(204).send(null);
    },
  );
}
