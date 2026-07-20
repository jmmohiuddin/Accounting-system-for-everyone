import { describe, expect, it } from 'vitest';
import {
  AUDIT_CHAIN_GENESIS,
  canonicalJson,
  computeAuditHash,
  type AuditHashFields,
} from '../../src/lib/audit-hash.js';

function fields(overrides: Partial<AuditHashFields> = {}): AuditHashFields {
  return {
    sequence: '1',
    eventType: 'journal.posted',
    entityType: 'journal-entry',
    entityId: 'e1',
    founderId: 'f1',
    payload: { entryId: 'e1', referenceNumber: 'JE-2026-000001' },
    occurredAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('canonicalJson', () => {
  it('produces identical output regardless of object key insertion order', () => {
    const a = canonicalJson({ b: 2, a: 1, c: { y: 2, x: 1 } });
    const b = canonicalJson({ a: 1, c: { x: 1, y: 2 }, b: 2 });
    expect(a).toBe(b);
  });

  it('produces identical output after a JSON round-trip (simulates Postgres JSONB storage)', () => {
    const original = { z: 'last', a: 'first', nested: { b: 2, a: 1 } };
    const before = canonicalJson(original);
    const after = canonicalJson(JSON.parse(JSON.stringify(original)));
    expect(before).toBe(after);
  });

  it('preserves array order (arrays are ordered by nature, unlike object keys)', () => {
    expect(canonicalJson([1, 2, 3])).not.toBe(canonicalJson([3, 2, 1]));
  });

  it('distinguishes null from a genuinely different value', () => {
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson({ a: null })).toBe('{"a":null}');
  });
});

describe('computeAuditHash', () => {
  it('is deterministic — same fields and prevHash always produce the same hash', () => {
    const h1 = computeAuditHash(fields(), AUDIT_CHAIN_GENESIS);
    const h2 = computeAuditHash(fields(), AUDIT_CHAIN_GENESIS);
    expect(h1).toBe(h2);
  });

  it('is a 64-character hex string (SHA-256)', () => {
    expect(computeAuditHash(fields(), AUDIT_CHAIN_GENESIS)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes if prevHash changes — this is what makes it a CHAIN', () => {
    const h1 = computeAuditHash(fields(), AUDIT_CHAIN_GENESIS);
    const h2 = computeAuditHash(fields(), 'some-other-hash');
    expect(h1).not.toBe(h2);
  });

  it('changes if any single field changes (tamper sensitivity)', () => {
    const base = computeAuditHash(fields(), AUDIT_CHAIN_GENESIS);
    expect(computeAuditHash(fields({ sequence: '2' }), AUDIT_CHAIN_GENESIS)).not.toBe(base);
    expect(
      computeAuditHash(fields({ eventType: 'journal.reversed' }), AUDIT_CHAIN_GENESIS),
    ).not.toBe(base);
    expect(computeAuditHash(fields({ entityId: 'e2' }), AUDIT_CHAIN_GENESIS)).not.toBe(base);
    expect(computeAuditHash(fields({ founderId: null }), AUDIT_CHAIN_GENESIS)).not.toBe(base);
    expect(
      computeAuditHash(
        fields({ payload: { entryId: 'e1', referenceNumber: 'TAMPERED' } }),
        AUDIT_CHAIN_GENESIS,
      ),
    ).not.toBe(base);
    expect(
      computeAuditHash(fields({ occurredAt: '2026-01-01T00:00:00.001Z' }), AUDIT_CHAIN_GENESIS),
    ).not.toBe(base);
  });

  it('is unaffected by the payload object being reconstructed with different key order', () => {
    const h1 = computeAuditHash(
      fields({ payload: { entryId: 'e1', referenceNumber: 'JE-2026-000001' } }),
      AUDIT_CHAIN_GENESIS,
    );
    const h2 = computeAuditHash(
      fields({ payload: { referenceNumber: 'JE-2026-000001', entryId: 'e1' } }),
      AUDIT_CHAIN_GENESIS,
    );
    expect(h1).toBe(h2);
  });
});
