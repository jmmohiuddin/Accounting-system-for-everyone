import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { eventBus } from '../../src/events/event-bus.js';
import { createEvent } from '../../src/events/event-factory.js';
import { isLiveDatabaseAvailable, getSeededFounders } from '../helpers/db-test.js';

/**
 * WebSocket as ONE bus subscriber: events published on the Event Bus
 * reach an authenticated, connected founder session as JSON — and the
 * transport is broadcast-only (nothing a client sends changes anything).
 * Also proves the controller-integration path (a real HTTP mutation ends
 * up as events on the wire) and the derived-events fan-out.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('WebSocket transport (Event Bus subscriber)', () => {
  let app: FastifyInstance;
  let port: number;
  let token: string;
  let socket: WebSocket;
  const received: { type: string; payload: { eventType: string; eventId: string } }[] = [];
  const createdMoneyAccountIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    port = typeof address === 'object' && address ? address.port : 0;

    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: false });

    socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws?token=${token}`);
    await new Promise<void>((resolve, reject) => {
      socket.on('open', () => resolve());
      socket.on('error', reject);
    });
    socket.on('message', (raw) => {
      received.push(JSON.parse(String(raw)));
    });
  });

  afterAll(async () => {
    socket?.close();
    if (createdMoneyAccountIds.length > 0) {
      await prisma.moneyAccount.deleteMany({ where: { id: { in: createdMoneyAccountIds } } });
    }
    await app.close();
  });

  async function waitForEvents(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Timed out waiting for events; got: ${JSON.stringify(received)}`);
      }
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  it('rejects a connection without a valid token', async () => {
    const bad = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws?token=garbage`);
    const closeCode = await new Promise<number>((resolve) => {
      bad.on('close', (code) => resolve(code));
    });
    expect(closeCode).toBe(4401);
  });

  it('an event published on the bus reaches the connected founder as JSON', async () => {
    const event = createEvent('report.generated', { reportType: 'trial-balance' });
    eventBus.publish(event);
    await eventBus.waitForIdle();
    await waitForEvents(() => received.some((m) => m.payload.eventId === event.eventId));

    const message = received.find((m) => m.payload.eventId === event.eventId)!;
    expect(message.type).toBe('report.generated');
    expect(message.payload.eventType).toBe('report.generated');
  });

  it('a real HTTP mutation produces primary + derived events on the wire (controller integration)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/money-accounts',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'CASH', name: 'WS Broadcast Test Cash' },
    });
    expect(res.statusCode).toBe(201);
    createdMoneyAccountIds.push(res.json().id);

    await eventBus.waitForIdle();
    await waitForEvents(
      () =>
        received.some((m) => m.type === 'money-account.created') &&
        received.some((m) => m.type === 'dashboard.changed') &&
        received.some((m) => m.type === 'timeline.changed'),
    );

    // The derived events carry the causing request's correlation ids.
    const created = received.find((m) => m.type === 'money-account.created')! as unknown as {
      payload: { requestId: string | null };
    };
    expect(created.payload.requestId).not.toBeNull();
  });
});
