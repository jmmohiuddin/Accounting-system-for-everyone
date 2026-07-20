import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@prisma/client';
import { AUDIT_CHAIN_GENESIS, computeAuditHash } from '../../src/lib/audit-hash.js';
import { runAuditTrailVerification } from '../../src/verification/audit-trail-verification.js';

/** Builds a genuinely valid, self-consistent chain of `count` rows — the
 * same construction the real AuditTrailService performs, just inline so
 * this test has no DB dependency. */
function buildValidChain(count: number): AuditEvent[] {
  const events: AuditEvent[] = [];
  let prevHash = AUDIT_CHAIN_GENESIS;

  for (let i = 1; i <= count; i++) {
    const sequence = BigInt(i);
    const occurredAt = new Date(`2026-01-01T00:00:0${i}.000Z`);
    const payload = { tagId: `tag-${i}`, name: `Tag ${i}` };
    const hash = computeAuditHash(
      {
        sequence: sequence.toString(),
        eventType: 'tag.created',
        entityType: 'tag',
        entityId: `tag-${i}`,
        founderId: null,
        payload,
        occurredAt: occurredAt.toISOString(),
      },
      prevHash,
    );
    events.push({
      id: `event-${i}`,
      sequence,
      eventType: 'tag.created',
      entityType: 'tag',
      entityId: `tag-${i}`,
      founderId: null,
      payload,
      occurredAt,
      requestId: null,
      correlationId: null,
      prevHash: i === 1 ? null : prevHash,
      hash,
      createdAt: occurredAt,
    } as AuditEvent);
    prevHash = hash;
  }
  return events;
}

describe('runAuditTrailVerification', () => {
  it('an empty chain reports a WARNING (nothing written yet), not a failure', async () => {
    const report = await runAuditTrailVerification([]);
    expect(report.summary.overallStatus).toBe('WARNING');
    expect(report.summary.fail).toBe(0);
  });

  it('a genuinely valid chain PASSes all three checks', async () => {
    const report = await runAuditTrailVerification(buildValidChain(5));
    expect(report.summary.overallStatus).toBe('PASS');
    expect(report.checks.map((c) => c.id).sort()).toEqual([
      'audit-hash-integrity',
      'audit-prev-hash-linkage',
      'audit-sequence-continuity',
    ]);
    for (const check of report.checks) expect(check.status).toBe('PASS');
  });

  it('a deleted row is caught as BOTH a sequence gap and a prevHash break, and is FAIL — never mistaken for a benign drop', async () => {
    // Correction to an earlier assumption (caught while writing this very
    // test, not guessed): sequence is computed from the chain's own tip
    // inside each write's transaction, never a native SEQUENCE, so a
    // failed/dropped write never consumes a number in the first place —
    // the next real write just reuses it. There is therefore no such
    // thing as a "benign" sequence gap under normal operation; a gap can
    // only mean a row was deleted (or the numbering was tampered with),
    // which is exactly what removing row 3 from an otherwise-valid chain
    // simulates: row 4's untouched prevHash now points at a hash that no
    // longer exists anywhere in the table.
    const events = buildValidChain(5);
    const withDeletedRow = events.filter((e) => e.sequence !== 3n);

    const report = await runAuditTrailVerification(withDeletedRow);
    const sequenceCheck = report.checks.find((c) => c.id === 'audit-sequence-continuity');
    expect(sequenceCheck?.status).toBe('FAIL');
    expect(sequenceCheck?.details).toEqual([
      { afterSequence: '2', expectedNext: '3', foundNext: '4' },
    ]);
    const linkageCheck = report.checks.find((c) => c.id === 'audit-prev-hash-linkage');
    expect(linkageCheck?.status).toBe('FAIL');
    expect(linkageCheck?.details).toEqual([{ sequence: '4', id: 'event-4' }]);
    // Each row is still individually self-consistent (a deletion doesn't
    // touch the surviving rows' own content) — the hash-integrity check
    // has nothing to flag here; the OTHER two checks are what catch this.
    expect(report.checks.find((c) => c.id === 'audit-hash-integrity')?.status).toBe('PASS');
    expect(report.summary.overallStatus).toBe('FAIL');
  });

  it('a tampered payload (hash left stale) is caught as a hash-integrity FAIL', async () => {
    const events = buildValidChain(5);
    const tampered = events.map((e) =>
      e.sequence === 3n ? { ...e, payload: { tagId: 'tag-3', name: 'TAMPERED' } } : e,
    );

    const report = await runAuditTrailVerification(tampered);
    const hashCheck = report.checks.find((c) => c.id === 'audit-hash-integrity');
    expect(hashCheck?.status).toBe('FAIL');
    expect(hashCheck?.details).toEqual([{ sequence: '3', id: 'event-3' }]);
    expect(report.summary.overallStatus).toBe('FAIL');
  });

  it("a rewritten row that also forges its OWN hash still breaks the NEXT row's prevHash linkage", async () => {
    const events = buildValidChain(5);
    // Attacker edits row 3's payload AND recomputes row 3's own hash to
    // stay self-consistent -- exactly what a single-row tamper (bypassing
    // Trigger 7) would look like. Row 4 onward still reference the
    // ORIGINAL row 3 hash, which no longer matches.
    const forgedPayload = { tagId: 'tag-3', name: 'TAMPERED' };
    const forgedHash = computeAuditHash(
      {
        sequence: '3',
        eventType: 'tag.created',
        entityType: 'tag',
        entityId: 'tag-3',
        founderId: null,
        payload: forgedPayload,
        occurredAt: events[2]!.occurredAt.toISOString(),
      },
      events[2]!.prevHash ?? AUDIT_CHAIN_GENESIS,
    );
    const tampered = events.map((e) =>
      e.sequence === 3n ? { ...e, payload: forgedPayload, hash: forgedHash } : e,
    );

    const report = await runAuditTrailVerification(tampered);
    // Row 3 itself is internally self-consistent (its own hash matches
    // its own content) -- the forgery is only visible one hop later.
    expect(report.checks.find((c) => c.id === 'audit-hash-integrity')?.status).toBe('PASS');
    const linkageCheck = report.checks.find((c) => c.id === 'audit-prev-hash-linkage');
    expect(linkageCheck?.status).toBe('FAIL');
    expect(linkageCheck?.details).toEqual([{ sequence: '4', id: 'event-4' }]);
    expect(report.summary.overallStatus).toBe('FAIL');
  });

  it('a broken first-row prevHash (not genesis) is caught by prev-hash linkage', async () => {
    const events = buildValidChain(3);
    const tampered = events.map((e, i) => (i === 0 ? { ...e, prevHash: 'not-genesis' } : e));

    const report = await runAuditTrailVerification(tampered);
    expect(report.checks.find((c) => c.id === 'audit-prev-hash-linkage')?.status).toBe('FAIL');
  });

  it('a chain that does not start at sequence 1 is flagged as a FAIL, same as any other gap', async () => {
    const events = buildValidChain(3).map((e) => ({ ...e, sequence: e.sequence + 10n }));

    const report = await runAuditTrailVerification(events);
    const sequenceCheck = report.checks.find((c) => c.id === 'audit-sequence-continuity');
    expect(sequenceCheck?.status).toBe('FAIL');
    expect(sequenceCheck?.details).toEqual([
      { afterSequence: '(none — first row)', expectedNext: '1', foundNext: '11' },
    ]);
    expect(report.summary.overallStatus).toBe('FAIL');
  });
});
