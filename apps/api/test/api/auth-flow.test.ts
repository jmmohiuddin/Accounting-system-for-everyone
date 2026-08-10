import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { eventBus } from '../../src/events/event-bus.js';
import type { AuthLoginFailedPayload } from '../../src/events/catalog.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';

/**
 * Full authentication flow over HTTP: login -> authenticated call ->
 * refresh rotation -> replay detection -> logout.
 *
 * Gated on the refresh_tokens table actually existing — i.e. this suite
 * self-activates the moment the phase_1c_founder_auth migration is
 * applied, and skips cleanly before that (same convention as every other
 * live-DB gate in this project).
 *
 * Cleanup: the test password is cleared and the founder's refresh tokens
 * are deleted afterwards, so repeated runs are self-contained.
 */

const TEST_PASSWORD = 'correct-horse-battery-staple-1c';

async function authTablesExist(): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'refresh_tokens'
      ) AS "exists"
    `;
    return rows[0]?.exists === true;
  } catch {
    return false;
  }
}

const dbAvailable = await isLiveDatabaseAvailable();
const authReady = dbAvailable && (await authTablesExist());

describe.skipIf(!authReady)('Auth flow (live, requires phase_1c_founder_auth migration)', () => {
  let app: FastifyInstance;
  let marufId: string;
  let marufName: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    marufId = maruf.id;
    marufName = maruf.name;
    await prisma.founder.update({
      where: { id: marufId },
      data: { passwordHash: await argon2.hash(TEST_PASSWORD) },
    });
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany({ where: { founderId: marufId } });
    await prisma.founder.update({ where: { id: marufId }, data: { passwordHash: null } });
    await app.close();
  });

  it('rejects a wrong password and an unknown name with the same 401', async () => {
    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { name: marufName, password: 'wrong-password-123' },
    });
    const unknownName = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { name: 'No Such Founder', password: TEST_PASSWORD },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownName.statusCode).toBe(401);
    // Identical message — the response must not reveal which part was wrong.
    expect(wrongPassword.json().error.message).toBe(unknownName.json().error.message);
  });

  it('login -> authenticated call -> refresh rotation -> replay defense -> logout', async () => {
    // Login.
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { name: marufName, password: TEST_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const session = login.json();
    expect(session.tokenType).toBe('Bearer');
    expect(session.founder.id).toBe(marufId);

    // The issued access token works on a protected route.
    const me = await app.inject({
      url: `/api/v1/founders/${marufId}`,
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    expect(me.statusCode).toBe(200);

    // Refresh rotates: new tokens come back, and they work.
    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const rotated = refreshed.json();
    expect(rotated.refreshToken).not.toBe(session.refreshToken);

    // Replaying the OLD (now-revoked) refresh token fails AND nukes every
    // session for this founder (theft response).
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(replay.statusCode).toBe(401);

    const rotatedNowDead = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: rotated.refreshToken },
    });
    expect(rotatedNowDead.statusCode).toBe(401);

    // Fresh login; logout revokes; the token is unusable afterwards.
    const login2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { name: marufName, password: TEST_PASSWORD },
    });
    const session2 = login2.json();

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      payload: { refreshToken: session2.refreshToken },
    });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: session2.refreshToken },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('a failed login never publishes the raw attempted name into the audit-bound event (Security & Integrity Audit, 2026-08-11)', async () => {
    const passwordLookingInput = 'Tr0ub4dor&3-my-actual-password!!';

    // A separate app instance -- its own rate-limit counter, so this
    // doesn't compete with the shared `app`'s login-attempt budget used
    // by the other tests in this file (both apps hit the same live DB).
    const isolatedApp = await buildApp();

    const captured: AuthLoginFailedPayload[] = [];
    const subscription = eventBus.subscribe('*', (event) => {
      if (event.eventType === 'auth.login.failed') {
        captured.push(event.payload as AuthLoginFailedPayload);
      }
    });

    try {
      // Simulates the realistic slip this fix exists for: a founder
      // pastes their password into the "name" field by autofill habit.
      const res = await isolatedApp.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { name: passwordLookingInput, password: 'irrelevant' },
      });
      expect(res.statusCode).toBe(401);

      await eventBus.waitForIdle();
      expect(captured).toHaveLength(1);

      const payload = captured[0]!;
      // The field simply doesn't exist anymore -- not just "empty".
      expect(payload).not.toHaveProperty('attemptedName');
      expect(payload.attemptedNameRecognized).toBe(false);
      expect(payload.founderId).toBeNull();
      expect(payload.stage).toBe('password');

      // Belt-and-braces: the raw string must not appear ANYWHERE in the
      // serialized payload, under any field name.
      expect(JSON.stringify(payload)).not.toContain(passwordLookingInput);
    } finally {
      subscription.unsubscribe();
      await isolatedApp.close();
    }
  });

  it('a founder with no password set cannot log in', async () => {
    const { mohiuddin } = await getSeededFounders(prisma);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { name: mohiuddin.name, password: TEST_PASSWORD },
    });
    expect(res.statusCode).toBe(401);
  });
});
