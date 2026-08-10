import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

/**
 * Security & Integrity Audit (2026-08-11) — `GET /ws` must enforce the same
 * `mfaVerified` gate every REST route already enforces via
 * `plugins/auth.ts`'s `authenticate` preHandler. Before this fix, a
 * provisional (password-only, pre-second-factor) token could still open
 * this realtime connection and receive the live domain-event feed.
 */
describe('WS /api/v1/ws — MFA gate', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  async function startApp(): Promise<number> {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('Expected a bound TCP address');
    }
    return address.port;
  }

  it('rejects a provisional (mfaVerified: false) token with close code 4401', async () => {
    const port = await startApp();
    const token = app.jwt.sign({ founderId: 'ws-test-founder-1', mfaVerified: false });

    // `@fastify/websocket` completes the transport-level upgrade (so
    // `open` always fires) before the route handler runs; rejection is
    // an immediate server-initiated close right after, which is what
    // this test actually asserts on.
    const result = await new Promise<{ code: number; reason: string }>((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws?token=${token}`);
      socket.on('close', (code, reason) => resolve({ code, reason: reason.toString() }));
      socket.on('error', () => {
        // The close handler still fires with the server's close code.
      });
    });

    expect(result.code).toBe(4401);
    expect(result.reason).toMatch(/MFA verification required/);
  });

  it('accepts a fully verified (mfaVerified: true) token', async () => {
    const port = await startApp();
    const token = app.jwt.sign({ founderId: 'ws-test-founder-2', mfaVerified: true });

    const opened = await new Promise<boolean>((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws?token=${token}`);
      socket.on('open', () => {
        socket.close();
        resolve(true);
      });
      socket.on('close', (code) => {
        if (code === 4401) reject(new Error('a fully verified token was rejected'));
      });
      socket.on('error', reject);
    });

    expect(opened).toBe(true);
  });

  it('rejects a missing token with close code 4401', async () => {
    const port = await startApp();

    const result = await new Promise<{ code: number }>((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws`);
      socket.on('close', (code) => resolve({ code }));
      socket.on('error', () => {
        // The close handler still fires with the server's close code.
      });
    });

    expect(result.code).toBe(4401);
  });

  it('rejects an invalid/garbage token with close code 4401', async () => {
    const port = await startApp();

    const result = await new Promise<{ code: number }>((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws?token=not-a-real-jwt`);
      socket.on('close', (code) => resolve({ code }));
      socket.on('error', () => {
        // The close handler still fires with the server's close code.
      });
    });

    expect(result.code).toBe(4401);
  });
});
