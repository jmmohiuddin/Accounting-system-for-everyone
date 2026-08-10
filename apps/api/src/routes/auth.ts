import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AuthenticationError } from '../errors/AppError.js';
import { eventBus, type EventPublisher } from '../events/event-bus.js';
import { createEvent } from '../events/event-factory.js';
import type { AccessTokenPayload } from '../plugins/jwt.js';
import { authService, ttlToMs } from '../services/auth-service/auth.service.js';
import { founderService } from '../services/founder-service/founder.service.js';
import { FounderSummaryDtoSchema } from './shared-schemas.js';

/**
 * Founder authentication endpoints. Controller responsibilities only:
 * validate, call the Auth Service, sign/return tokens. Every RULE
 * (credential checking, rotation, replay handling, TOTP verification)
 * lives in the service.
 *
 * JWT signing happens here — not in the service — because the JWT
 * instance is Fastify plumbing (plugins/jwt.ts) and the Auth Service is
 * deliberately framework-free.
 *
 * Login carries its own, much stricter rate limit than the global one:
 * five attempts a minute is generous for two founders and hostile to a
 * password-guessing loop. The MFA endpoints (login-verify, enroll-verify,
 * disable) carry the same limit for the same reason — a 6-digit TOTP code
 * is exactly the kind of thing a tight rate limit exists to protect.
 *
 * MFA (Architecture SEC-02, founder decision 2026-07-20): a founder with
 * `mfaEnabled` does NOT receive tokens from `/auth/login` — only a
 * short-lived `mfaToken` (signed `mfaVerified: false`, which
 * `plugins/auth.ts`'s `authenticate` refuses everywhere else) that
 * `/auth/mfa/login-verify` exchanges for the real session after checking a
 * TOTP code. A founder without MFA enrolled logs in exactly as before
 * (rollout policy: never force-locked before they choose to enroll).
 *
 * Audit events (Architecture §22 AT-01, founder decision 2026-07-20):
 * `auth.login.succeeded`/`auth.login.failed`/`auth.logout` are published
 * from HERE, not the Auth Service — "login succeeded" is a fact about the
 * FULL two-step flow (password, then TOTP if enrolled), which only this
 * controller's orchestration actually knows; the service's own
 * `verifyCredentials`/`verifyMfaLoginCode` each see only one step and
 * would either fire too early (password right, MFA still pending isn't a
 * completed login) or need awkward "don't fire yet" signaling back out.
 * Every publish site here mirrors the Event Platform's existing
 * post-commit, best-effort convention (Journal Posting Service, Auth
 * Service's own MFA events) — never anything that could fail or block the
 * response.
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
  founder: FounderSummaryDtoSchema,
});

const FullLoginResponse = TokensResponse.extend({ mfaRequired: z.literal(false) });
const MfaChallengeResponse = z.object({
  mfaRequired: z.literal(true),
  mfaToken: z.string(),
  expiresIn: z.number().int(),
});
const LoginResponse = z.discriminatedUnion('mfaRequired', [
  FullLoginResponse,
  MfaChallengeResponse,
]);

const TotpCode = z.string().regex(/^\d{6}$/, 'Must be a 6-digit code');
const MfaLoginVerifyBody = z.object({
  mfaToken: z.string().min(1).max(2048),
  code: TotpCode,
});
const MfaEnrollmentStartResponse = z.object({
  secret: z.string(),
  otpauthUrl: z.string(),
});
const MfaEnrollVerifyBody = z.object({ code: TotpCode });
const MfaDisableBody = z.object({
  password: z.string().min(1).max(1024),
  code: TotpCode,
});

/** How long a provisional (password-verified, TOTP-pending) token lives —
 * intentionally much shorter than a real access token: it grants nothing
 * but the right to attempt the second factor. */
const MFA_CHALLENGE_TTL = '5m';

export default async function authRoutes(
  app: FastifyInstance,
  opts: { events?: EventPublisher } = {},
) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const accessTtlSeconds = Math.floor(ttlToMs(env.JWT_ACCESS_TTL) / 1000);
  const mfaChallengeTtlSeconds = Math.floor(ttlToMs(MFA_CHALLENGE_TTL) / 1000);
  const mfaRateLimit = { rateLimit: { max: 5, timeWindow: '1 minute' } };
  const events = opts.events ?? eventBus;

  function signSession(founderId: string) {
    return app.jwt.sign({ founderId, mfaVerified: true });
  }

  async function fullLoginResponse(founder: { id: string; name: string; mfaEnabled: boolean }) {
    const refresh = await authService.issueRefreshToken(founder.id);
    events.publish(createEvent('auth.login.succeeded', { founderId: founder.id }));
    return {
      mfaRequired: false as const,
      tokenType: 'Bearer' as const,
      accessToken: signSession(founder.id),
      expiresIn: accessTtlSeconds,
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
      founder: { id: founder.id, name: founder.name, mfaEnabled: founder.mfaEnabled },
    };
  }

  r.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Founder login',
        body: LoginBody,
        response: { 200: LoginResponse },
      },
    },
    async (request) => {
      let founder;
      try {
        founder = await authService.verifyCredentials(request.body.name, request.body.password);
      } catch (error) {
        const founderId = await authService.lookupFounderIdByName(request.body.name);
        events.publish(
          createEvent('auth.login.failed', {
            attemptedNameRecognized: founderId !== null,
            founderId,
            stage: 'password',
          }),
        );
        throw error;
      }

      if (founder.mfaEnabled) {
        const mfaToken = app.jwt.sign(
          { founderId: founder.id, mfaVerified: false },
          { expiresIn: MFA_CHALLENGE_TTL },
        );
        request.log.info({ founderId: founder.id }, 'founder password verified, awaiting MFA');
        return { mfaRequired: true as const, mfaToken, expiresIn: mfaChallengeTtlSeconds };
      }

      request.log.info({ founderId: founder.id }, 'founder logged in');
      return fullLoginResponse(founder);
    },
  );

  r.post(
    '/auth/mfa/login-verify',
    {
      config: mfaRateLimit,
      schema: {
        tags: ['auth'],
        summary: 'Complete login by verifying a TOTP code against a login mfaToken',
        body: MfaLoginVerifyBody,
        response: { 200: FullLoginResponse },
      },
    },
    async (request) => {
      let payload: AccessTokenPayload;
      try {
        payload = app.jwt.verify<AccessTokenPayload>(request.body.mfaToken);
      } catch {
        throw new AuthenticationError('Invalid or expired MFA challenge');
      }
      // Defense in depth: this endpoint must only ever accept the
      // provisional token /auth/login issues, never an already-full
      // session token (which would make this a pointless extra step, not
      // a second factor).
      if (payload.mfaVerified) {
        throw new AuthenticationError('Invalid or expired MFA challenge');
      }

      let founder;
      try {
        founder = await authService.verifyMfaLoginCode(payload.founderId, request.body.code);
      } catch (error) {
        events.publish(
          createEvent('auth.login.failed', {
            attemptedNameRecognized: true,
            founderId: payload.founderId,
            stage: 'mfa',
          }),
        );
        throw error;
      }
      request.log.info({ founderId: founder.id }, 'founder completed MFA login');
      return fullLoginResponse(founder);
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
      // A refresh token can only exist after a full (MFA-complete, if
      // applicable) login, so the replacement access token is a full
      // session too — never provisional.
      const accessToken = signSession(rotated.founderId);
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
      const founderId = await authService.revokeRefreshToken(request.body.refreshToken);
      if (founderId) {
        events.publish(createEvent('auth.logout', { founderId }));
      }
      return reply.status(204).send(null);
    },
  );

  r.post(
    '/auth/mfa/enroll',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['auth'],
        summary: 'Start (or restart) TOTP enrollment for the signed-in founder',
        security: [{ bearerAuth: [] }],
        response: { 200: MfaEnrollmentStartResponse },
      },
    },
    async (request) => {
      return authService.startMfaEnrollment(request.user.founderId);
    },
  );

  r.post(
    '/auth/mfa/enroll/verify',
    {
      preHandler: app.requireFounder,
      config: mfaRateLimit,
      schema: {
        tags: ['auth'],
        summary: 'Confirm enrollment with a TOTP code and enable MFA',
        security: [{ bearerAuth: [] }],
        body: MfaEnrollVerifyBody,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await authService.confirmMfaEnrollment(request.user.founderId, request.body.code);
      return reply.status(204).send(null);
    },
  );

  r.post(
    '/auth/mfa/disable',
    {
      preHandler: app.requireFounder,
      config: mfaRateLimit,
      schema: {
        tags: ['auth'],
        summary: 'Disable MFA — requires the current password AND a current TOTP code',
        security: [{ bearerAuth: [] }],
        body: MfaDisableBody,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await authService.disableMfa(
        request.user.founderId,
        request.body.password,
        request.body.code,
      );
      return reply.status(204).send(null);
    },
  );
}
