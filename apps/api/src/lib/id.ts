import { v7 as uuidv7 } from 'uuid';

/**
 * Every primary key in the system is a UUIDv7 (Development Specification,
 * 2026-07-16, implementation rule 1).
 *
 * Generated in application code, not via Prisma's `@default(uuid(7))`.
 * That schema syntax was tested and accepted by `prisma validate`/`prisma
 * generate` at the pinned Prisma version (5.22.0), but no actual v7
 * generation logic could be found in the generated runtime — rather than
 * trust an unverifiable code path in a financial system, ID generation
 * moved to this single, directly-testable function using the `uuid`
 * package's `v7()`, empirically confirmed to produce correctly-versioned
 * (RFC 9562 version nibble `7`), time-sortable UUIDs.
 *
 * Time-sortable matters here specifically because it improves B-tree index
 * locality on every foreign-keyed insert (journal_lines referencing
 * journal_entries, accounts, money_accounts) compared to random UUIDv4 —
 * the reason the founder asked for v7 over v4 in the first place.
 */
export function generateId(): string {
  return uuidv7();
}
