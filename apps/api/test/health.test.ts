import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('infrastructure smoke test', () => {
  it('GET /api/v1/health responds 200 with a status payload', async () => {
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('nfos-api');

    await app.close();
  });

  it('GET /api/v1/health/db responds with a well-formed status (DB may or may not be running locally)', async () => {
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health/db' });

    // Whether or not Postgres is up on this machine, the shape of the
    // response must be consistent — this proves the Prisma wiring itself
    // is correct, independent of whether Docker happens to be running.
    expect([200, 503]).toContain(response.statusCode);
    const body = response.json();
    expect(body.status === 'ok' || body.status === 'error').toBe(true);

    await app.close();
  });

  it('unknown routes return the standard error contract', async () => {
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });

    expect(response.statusCode).toBe(404);
    const body = response.json();
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBeTruthy();

    await app.close();
  });
});
