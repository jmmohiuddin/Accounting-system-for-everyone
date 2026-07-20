import type { AuditEventRepository } from '../audit-event-repository/types.js';

/** Same shape as JournalUnitOfWork -- a single-repository transaction
 * scope, kept as its own interface so Audit Trail Service depends on
 * this, never on a raw Prisma transaction client. */
export interface AuditChainWriteContext {
  auditEventRepository: AuditEventRepository;
}

/**
 * The only place that opens a database transaction for an audit-chain
 * append. Audit Trail Service's `record()` needs to read the chain's
 * current tip (for `sequence`/`prevHash`) and insert the new row as one
 * atomic, SERIALIZABLE unit -- otherwise two near-simultaneous appends
 * could both read the same tip and compute the same next `sequence`,
 * silently forking the chain instead of extending it. Under SERIALIZABLE
 * isolation, Postgres detects that conflict and aborts one transaction
 * instead.
 */
export interface AuditChainUnitOfWork {
  runSerializable<T>(fn: (ctx: AuditChainWriteContext) => Promise<T>): Promise<T>;
}
