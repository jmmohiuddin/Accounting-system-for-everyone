import websocketPlugin from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import type { WebSocket } from 'ws';

/**
 * Real-time sync transport (Development Specification §2.4).
 *
 * Registers `@fastify/websocket` and a small connection registry so any
 * future service can broadcast a domain event (e.g. `transaction.posted`,
 * `equity.updated`) to both founders' currently-connected sessions the
 * instant a change commits.
 *
 * Important, per the Development Specification: these events are a signal to
 * re-fetch, never the source of truth. No business events are emitted yet —
 * that starts in Phase 1 once there is a real ledger to emit events about.
 */
export interface RealtimeEvent {
  type: string;
  payload: unknown;
}

class ConnectionRegistry {
  private readonly byFounder = new Map<string, Set<WebSocket>>();

  add(founderId: string, socket: WebSocket): void {
    if (!this.byFounder.has(founderId)) {
      this.byFounder.set(founderId, new Set());
    }
    this.byFounder.get(founderId)!.add(socket);
  }

  remove(founderId: string, socket: WebSocket): void {
    this.byFounder.get(founderId)?.delete(socket);
  }

  /** Broadcasts to specific founders (default: everyone connected). */
  broadcast(event: RealtimeEvent, founderIds?: string[]): void {
    const targets = founderIds ?? Array.from(this.byFounder.keys());
    const message = JSON.stringify(event);
    for (const founderId of targets) {
      for (const socket of this.byFounder.get(founderId) ?? []) {
        if (socket.readyState === socket.OPEN) {
          socket.send(message);
        }
      }
    }
  }
}

export default fp(async function realtimePlugin(app: FastifyInstance) {
  await app.register(websocketPlugin);
  app.decorate('realtime', new ConnectionRegistry());
});

declare module 'fastify' {
  interface FastifyInstance {
    realtime: ConnectionRegistry;
  }
}
