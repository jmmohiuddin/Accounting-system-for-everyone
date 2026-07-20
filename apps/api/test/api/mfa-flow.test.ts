import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import { authenticator } from 'otplib';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';

/**
 * Full MFA lifecycle over real HTTP (Architecture SEC-02, founder decision
 * 2026-07-20): enroll -> confirm -> gated login -> disable (password +
 * TOTP). Same live-DB self-activation convention as auth-flow.test.ts.
 * Deliberately uses Mohiuddin's row, not Maruf's — auth-flow.test.ts
 * already mutates Maruf's password concurrently (vitest runs test files
 * in parallel), and two suites racing to set/clear the same founder's
 * password produces spurious failures in both.
 */

const TEST_PASSWORD = 'correct-horse-battery-staple-mfa';

async function authTablesExist(): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'founders' AND column_name = 'mfa_enabled'
      ) AS "exists"
    `;
    return rows[0]?.exists === true;
  } catch {
    return false;
  }
}

const dbAvailable = await isLiveDatabaseAvailable();
const mfaReady = dbAvailable && (await authTablesExist());

describe.skipIf(!mfaReady)('MFA flow (live, requires mfa_totp migration)', () => {
  let app: FastifyInstance;
  let founderId: string;
  let founderName: string;

  beforeAll(async () => {
    app = await buildApp();
    const { mohiuddin } = await getSeededFounders(prisma);
    founderId = mohiuddin.id;
    founderName = mohiuddin.name;
    await prisma.founder.update({
      where: { id: founderId },
      data: { passwordHash: await argon2.hash(TEST_PASSWORD) },
    });
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany({ where: { founderId } });
    await prisma.founder.update({
      where: { id: founderId },
      data: { passwordHash: null, mfaEnabled: false, mfaSecretEncrypted: null },
    });
    await app.close();
  });

  async function login() {
    return app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { name: founderName, password: TEST_PASSWORD },
    });
  }

  it('a founder without MFA enrolled logs in exactly as before (rollout policy)', async () => {
    const res = await login();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mfaRequired).toBe(false);
    expect(body.accessToken).toBeTruthy();
    expect(body.founder.mfaEnabled).toBe(false);
  });

  it('a provisional (mfaVerified: false) token is refused by every protected route', async () => {
    const provisional = app.jwt.sign({ founderId, mfaVerified: false });
    const res = await app.inject({
      url: `/api/v1/founders/${founderId}`,
      headers: { authorization: `Bearer ${provisional}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('full enrollment -> gated login -> disable lifecycle', async () => {
    // 1. Log in with password only (MFA not yet enrolled) to get a real session.
    const loginRes = await login();
    const { accessToken } = loginRes.json();
    const auth = { authorization: `Bearer ${accessToken}` };

    // 2. Start enrollment.
    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enroll',
      headers: auth,
    });
    expect(enrollRes.statusCode).toBe(200);
    const { secret, otpauthUrl } = enrollRes.json();
    expect(otpauthUrl).toContain('otpauth://totp/');

    // 3. Confirm with a wrong code first — must not enable MFA.
    const wrongConfirm = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enroll/verify',
      headers: auth,
      payload: { code: '000000' },
    });
    expect(wrongConfirm.statusCode).toBe(401);

    // 4. Confirm with the real code — enables MFA.
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enroll/verify',
      headers: auth,
      payload: { code: authenticator.generate(secret) },
    });
    expect(confirmRes.statusCode).toBe(204);

    // 5. Logging in now yields a challenge, not tokens.
    const gatedLogin = await login();
    expect(gatedLogin.statusCode).toBe(200);
    const challenge = gatedLogin.json();
    expect(challenge.mfaRequired).toBe(true);
    expect(challenge.mfaToken).toBeTruthy();
    expect(challenge.accessToken).toBeUndefined();
    expect(challenge.refreshToken).toBeUndefined();

    // 6. A wrong code against the challenge fails.
    const wrongVerify = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/login-verify',
      payload: { mfaToken: challenge.mfaToken, code: '000000' },
    });
    expect(wrongVerify.statusCode).toBe(401);

    // 7. The right code completes login with a full, usable session.
    const rightVerify = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/login-verify',
      payload: { mfaToken: challenge.mfaToken, code: authenticator.generate(secret) },
    });
    expect(rightVerify.statusCode).toBe(200);
    const session = rightVerify.json();
    expect(session.mfaRequired).toBe(false);
    expect(session.founder.mfaEnabled).toBe(true);

    const sessionAuth = { authorization: `Bearer ${session.accessToken}` };
    const protectedCall = await app.inject({
      url: `/api/v1/founders/${founderId}`,
      headers: sessionAuth,
    });
    expect(protectedCall.statusCode).toBe(200);

    // 8. Disabling requires BOTH password and code — wrong password fails,
    // even with a correct code, and MFA stays on. (Checked directly
    // against the DB, not via another /auth/login call — that endpoint's
    // own strict rate limit is shared across this whole test.)
    const wrongPasswordDisable = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: sessionAuth,
      payload: { password: 'not-the-password', code: authenticator.generate(secret) },
    });
    expect(wrongPasswordDisable.statusCode).toBe(401);
    expect((await prisma.founder.findUniqueOrThrow({ where: { id: founderId } })).mfaEnabled).toBe(
      true,
    );

    // 9. Wrong code fails too, even with the correct password.
    const wrongCodeDisable = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: sessionAuth,
      payload: { password: TEST_PASSWORD, code: '000000' },
    });
    expect(wrongCodeDisable.statusCode).toBe(401);
    expect((await prisma.founder.findUniqueOrThrow({ where: { id: founderId } })).mfaEnabled).toBe(
      true,
    );

    // 10. Correct password + correct code disables MFA.
    const disableRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: sessionAuth,
      payload: { password: TEST_PASSWORD, code: authenticator.generate(secret) },
    });
    expect(disableRes.statusCode).toBe(204);

    const finalLogin = await login();
    expect(finalLogin.json().mfaRequired).toBe(false);
  });
});
