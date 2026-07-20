import { describe, expect, it } from 'vitest';
import { generateId } from '../../src/lib/id.js';
import { AUDIT_CHAIN_GENESIS, computeAuditHash } from '../../src/lib/audit-hash.js';
import { isLiveDatabaseAvailable, withRollback } from '../helpers/db-test.js';

/**
 * Trigger 7 — Audit Event Immutability (Architecture §22 AT-02). Same
 * exact BEFORE UPDATE OR DELETE, unconditional pattern as Trigger 5 — see
 * that trigger's own test file for the precedent this mirrors.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** A huge, effectively-unique sequence per call — this fixture only needs
 * to prove UPDATE/DELETE are rejected, never real chain semantics, but
 * `sequence` is UNIQUE across the whole real table (not just this rolled-
 * back transaction), so a fixed small value would collide with genuine
 * rows the live database already has from real usage. */
function nextTestSequence(): bigint {
  return BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1_000_000));
}

function auditFixture(occurredAt = new Date('2026-01-01T00:00:00.000Z')) {
  const sequence = nextTestSequence();
  const hash = computeAuditHash(
    {
      sequence: sequence.toString(),
      eventType: 'tag.created',
      entityType: 'tag',
      entityId: null,
      founderId: null,
      payload: { tagId: 'fixture', name: 'Fixture' },
      occurredAt: occurredAt.toISOString(),
    },
    AUDIT_CHAIN_GENESIS,
  );
  return {
    id: generateId(),
    sequence,
    eventType: 'tag.created',
    entityType: 'tag',
    entityId: null,
    founderId: null,
    payload: { tagId: 'fixture', name: 'Fixture' },
    occurredAt,
    requestId: null,
    correlationId: null,
    prevHash: null,
    hash,
  };
}

describe.skipIf(!dbAvailable)('Trigger 7 — Audit Event Immutability (AT-02)', () => {
  it('positive: a normal INSERT is unaffected by this trigger', async () => {
    await withRollback(async (tx) => {
      const fixture = auditFixture();
      const row = await tx.auditEvent.create({ data: fixture });
      expect(row.id).toBeDefined();
      expect(row.hash).toBe(fixture.hash);
    });
  });

  it('negative: UPDATE on audit_events fails with AT-02', async () => {
    await withRollback(async (tx) => {
      const row = await tx.auditEvent.create({ data: auditFixture() });

      await expect(
        tx.auditEvent.update({ where: { id: row.id }, data: { eventType: 'tampered' } }),
      ).rejects.toThrow(/AT-02/);
    });
  });

  it('negative: DELETE on audit_events fails with AT-02', async () => {
    await withRollback(async (tx) => {
      const row = await tx.auditEvent.create({ data: auditFixture() });

      await expect(tx.auditEvent.delete({ where: { id: row.id } })).rejects.toThrow(/AT-02/);
    });
  });

  it('boundary: a no-op UPDATE (identical value) is still blocked — unconditional, no exceptions', async () => {
    await withRollback(async (tx) => {
      const fixture = auditFixture();
      const row = await tx.auditEvent.create({ data: fixture });

      await expect(
        tx.auditEvent.update({ where: { id: row.id }, data: { eventType: fixture.eventType } }),
      ).rejects.toThrow(/AT-02/);
    });
  });

  it('an attempt to rewrite the hash itself (the exact tampering this trigger exists to stop) is blocked', async () => {
    await withRollback(async (tx) => {
      const row = await tx.auditEvent.create({ data: auditFixture() });

      await expect(
        tx.auditEvent.update({ where: { id: row.id }, data: { hash: 'forged-hash-value' } }),
      ).rejects.toThrow(/AT-02/);
    });
  });

  it('concurrency: two concurrent UPDATE attempts on different rows both independently fail', async () => {
    const attemptUpdate = () =>
      withRollback(async (tx) => {
        const row = await tx.auditEvent.create({ data: auditFixture() });
        return tx.auditEvent.update({ where: { id: row.id }, data: { eventType: 'tampered' } });
      });

    const outcomes = await Promise.allSettled([attemptUpdate(), attemptUpdate()]);
    expect(outcomes.every((o) => o.status === 'rejected')).toBe(true);
    for (const o of outcomes) {
      if (o.status === 'rejected') expect(String(o.reason)).toMatch(/AT-02/);
    }
  });
});
