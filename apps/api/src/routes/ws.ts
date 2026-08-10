import type { FastifyInstance } from 'fastify';
import type { AccessTokenPayload } from '../plugins/jwt.js';

/**
 * WebSocket connection endpoint (Development Specification §2.4).
 *
 * Browsers cannot set custom headers during the WebSocket handshake, so the
 * access token is passed as a query parameter here and verified manually —
 * this is the one deliberate exception to "auth always via Authorization
 * header" and is standard practice for WS auth.
 *
 * No domain events are wired up yet; this route only proves a founder can
 * open an authenticated realtime connection. Phase 1 services will call
 * `app.realtime.broadcast(...)` once there are real transactions to announce.
 */
export default async function wsRoutes(app: FastifyInstance) {
  app.get('/ws', { websocket: true }, (socket, request) => {
    const token = (request.query as { token?: string }).token;

    if (!token) {
      socket.close(4401, 'Missing authentication token');
      return;
    }

    let payload: AccessTokenPayload;
    try {
      payload = app.jwt.verify<AccessTokenPayload>(token);
    } catch {
      socket.close(4401, 'Invalid or expired token');
      return;
    }

    // Same `mfaVerified` gate as `plugins/auth.ts`'s `authenticate`
    // preHandler (Security & Integrity Audit, 2026-08-11): a provisional,
    // password-only token (mfaVerified: false, issued by POST /auth/login
    // while a second factor is still pending) must not be able to reach
    // this realtime feed any more than it can reach a REST route.
    if (!payload.mfaVerified) {
      socket.close(4401, 'MFA verification required');
      return;
    }

    app.realtime.add(payload.founderId, socket);
    request.log.info({ founderId: payload.founderId }, 'realtime connection established');

    socket.on('close', () => {
      app.realtime.remove(payload.founderId, socket);
    });
  });
}
