import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { generateId } from '../../src/lib/id.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';

/**
 * API platform security + contract tests. These exercise the HTTP surface
 * itself (headers, auth gates, error contract, validation shape, OpenAPI)
 * — business behavior has its own suites. Signed test JWTs stand in for
 * the login flow, so none of this depends on the auth migration being
 * applied; the DB is needed only for the authorization (founder-exists)
 * check and is gated accordingly.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('API security & contract', () => {
  let app: FastifyInstance;
  let marufId: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    marufId = maruf.id;
  });

  afterAll(async () => {
    await app.close();
  });

  function tokenFor(founderId: string): string {
    return app.jwt.sign({ founderId, mfaVerified: true });
  }

  describe('authentication gate', () => {
    it('rejects a protected route without a token (401, standard contract)', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/founders' });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('AUTHENTICATION_ERROR');
      expect(res.json().error.requestId).toBeTruthy();
    });

    it('rejects a garbage token (401)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/founders',
        headers: { authorization: 'Bearer not-a-jwt' },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('AUTHENTICATION_ERROR');
    });

    it('every business route group is behind the gate', async () => {
      const routes = [
        '/api/v1/founders',
        '/api/v1/money-accounts',
        '/api/v1/accounts',
        '/api/v1/journal',
        '/api/v1/timeline',
        '/api/v1/reports/trial-balance',
        '/api/v1/financial/money-snapshot',
        '/api/v1/dashboard',
      ];
      for (const url of routes) {
        const res = await app.inject({ method: 'GET', url });
        expect(res.statusCode, url).toBe(401);
      }
    });
  });

  describe('authorization (founder must exist)', () => {
    it('rejects a validly-signed token whose founder does not exist (403)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/founders',
        headers: { authorization: `Bearer ${tokenFor(generateId())}` },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('AUTHORIZATION_ERROR');
    });

    it('accepts a validly-signed token for a real founder (200)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/founders',
        headers: { authorization: `Bearer ${tokenFor(marufId)}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toHaveLength(2);
      // DTO leak check: only id + name + mfaEnabled, never
      // passwordHash/mfaSecretEncrypted/createdAt.
      expect(Object.keys(body[0]).sort()).toEqual(['id', 'mfaEnabled', 'name']);
    });
  });

  describe('response headers & observability', () => {
    it('echoes x-request-id and x-correlation-id on every response', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.headers['x-correlation-id']).toBe(res.headers['x-request-id']);
    });

    it('honors a well-formed client correlation id and rejects a hostile one', async () => {
      const good = await app.inject({
        method: 'GET',
        url: '/api/v1/health',
        headers: { 'x-correlation-id': 'op-1234.retry:2' },
      });
      expect(good.headers['x-correlation-id']).toBe('op-1234.retry:2');

      const hostile = await app.inject({
        method: 'GET',
        url: '/api/v1/health',
        headers: { 'x-correlation-id': 'bad\nvalue with spaces' },
      });
      // Falls back to the server-generated request id.
      expect(hostile.headers['x-correlation-id']).toBe(hostile.headers['x-request-id']);
    });

    it('sends helmet security headers', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeTruthy();
    });

    it('sends rate-limit headers', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(res.headers['x-ratelimit-limit']).toBeTruthy();
    });

    it('exposes liveness, readiness, and metrics endpoints', async () => {
      expect((await app.inject({ url: '/api/v1/health/live' })).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/v1/health/ready' })).statusCode).toBe(200);
      const metrics = await app.inject({ url: '/api/v1/metrics' });
      expect(metrics.statusCode).toBe(200);
      expect(metrics.json().routes.length).toBeGreaterThan(0);
    });
  });

  describe('validation contract', () => {
    it('login body validation failures use the standard VALIDATION_ERROR shape', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { name: '' },
      });
      expect(res.statusCode).toBe(400);
      const body = res.json();
      expect(body.error.code).toBe('VALIDATION_ERROR');
      expect(body.error.requestId).toBeTruthy();
    });

    it('bad enum/uuid query parameters are rejected with 400, not 500', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/journal?entryType=NOT_A_TYPE',
        headers: { authorization: `Bearer ${tokenFor(marufId)}` },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('a service-level zod failure (engine schema) is also a consistent 400', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/journal/expense',
        headers: { authorization: `Bearer ${tokenFor(marufId)}` },
        payload: {
          categoryAccountCode: '6200',
          amount: '10.999', // 3 decimal places — rejected by the engine schema
          moneyAccountId: generateId(),
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('rate limiting', () => {
    it('exceeding the global limit returns 429 on the standard contract, never a 500 (regression)', async () => {
      // Fresh app so this suite's other requests don't share the counter.
      const isolated = await buildApp();
      let last = { statusCode: 200, body: '' };
      for (let i = 0; i < 101 && last.statusCode !== 429; i++) {
        const res = await isolated.inject({ url: '/api/v1/health/live' });
        last = { statusCode: res.statusCode, body: res.body };
      }
      expect(last.statusCode).toBe(429);
      const body = JSON.parse(last.body);
      expect(body.error.code).toBe('RATE_LIMITED');
      expect(body.error.requestId).toBeTruthy();
      await isolated.close();
    });
  });

  describe('OpenAPI', () => {
    it('serves a spec documenting the business routes', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
      expect(res.statusCode).toBe(200);
      const spec = res.json();
      expect(spec.openapi).toMatch(/^3\./);
      expect(spec.paths['/api/v1/journal/expense']).toBeTruthy();
      expect(spec.paths['/api/v1/auth/login']).toBeTruthy();
      expect(spec.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
    });
  });
});
