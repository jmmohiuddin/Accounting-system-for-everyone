import type { IsoDateString } from '../common.js';

/**
 * One row of the Audit Trail hash chain (Architecture §22 AT-01/AT-02).
 * `sequence`/`hash`/`prevHash` are what let a Trace UI (or a founder
 * inspecting `verify:audit-trail`'s output) see that this event's
 * position in history is provable, not just asserted. `payload` is
 * whatever the source domain event carried — deliberately `unknown` here
 * rather than a closed union, since new audited event types are expected
 * to keep joining the allowlist (events/audit-chain.subscriber.ts)
 * without this shared type needing to change every time.
 */
export interface AuditEventDto {
  id: string;
  /** BigInt over the wire as a decimal string (native JSON has no bigint). */
  sequence: string;
  eventType: string;
  entityType: string | null;
  entityId: string | null;
  founderId: string | null;
  payload: unknown;
  occurredAt: IsoDateString;
  requestId: string | null;
  correlationId: string | null;
  prevHash: string | null;
  hash: string;
}
