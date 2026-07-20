import { createHash } from 'node:crypto';

/**
 * Hash-chain primitives for the Audit Trail (Architecture §22 AT-02,
 * founder decision 2026-07-20). SHA-256 via Node's built-in `crypto` —
 * same choice already used elsewhere in this codebase (refresh-token
 * hashing, MFA-secret encryption); no new dependency.
 *
 * Every row's `hash` covers its own content chained to the previous row's
 * `hash` — the standard hash-chain construction: altering row N (or
 * deleting it, or reordering it) changes what a fresh recomputation of
 * every hash from N onward produces, which no longer matches what's
 * stored from N+1 forward. That mismatch — not the row itself — is what
 * verification detects.
 */

/** Stored as `prevHash` conceptually for the very first row the chain
 * ever had, though the DB column itself is `null` for that row (see
 * schema.prisma's AuditEvent comment) — this fixed marker is what both
 * the write path and the verification CLI feed into the hash function in
 * that one case, so "first row" is a well-defined, reproducible input
 * rather than an ad hoc special case. */
export const AUDIT_CHAIN_GENESIS = 'NFOS-AUDIT-CHAIN-GENESIS';

export interface AuditHashFields {
  /** BigInt as a decimal string — JSON.stringify cannot serialize a
   * native bigint, and a stable textual form is required for hashing
   * regardless. */
  sequence: string;
  eventType: string;
  entityType: string | null;
  entityId: string | null;
  founderId: string | null;
  /** The source domain event's own payload, as stored — an arbitrary JSON
   * value. Canonicalized recursively (see `canonicalJson`) so the hash
   * never depends on JS object key insertion order or on how Postgres's
   * JSONB storage happens to reorder keys internally. */
  payload: unknown;
  /** ISO 8601 string (matches DomainEvent.occurredAt's own wire format). */
  occurredAt: string;
}

/**
 * Deterministic JSON serialization: object keys are sorted recursively
 * before stringifying, so two logically-identical objects with different
 * key insertion order (or a value that has round-tripped through
 * Postgres JSONB storage, which does not preserve key order) always
 * produce byte-identical output. This is what makes hash verification
 * reproducible purely from what's stored in the database — it never
 * relies on any particular serialization behavior of the database engine
 * itself.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map(
      (key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
    );
  return `{${entries.join(',')}}`;
}

/** The exact string that gets hashed for one audit row — exposed
 * separately from `computeAuditHash` so tests (and, if ever needed,
 * manual forensic inspection) can see precisely what was covered. */
export function canonicalAuditContent(fields: AuditHashFields, prevHash: string): string {
  return canonicalJson({
    sequence: fields.sequence,
    eventType: fields.eventType,
    entityType: fields.entityType,
    entityId: fields.entityId,
    founderId: fields.founderId,
    payload: fields.payload,
    occurredAt: fields.occurredAt,
    prevHash,
  });
}

/** `prevHash`: the previous row's stored `hash`, or `AUDIT_CHAIN_GENESIS`
 * for the chain's first row (never the DB's literal `null` — see that
 * constant's own doc). */
export function computeAuditHash(fields: AuditHashFields, prevHash: string): string {
  return createHash('sha256').update(canonicalAuditContent(fields, prevHash)).digest('hex');
}
