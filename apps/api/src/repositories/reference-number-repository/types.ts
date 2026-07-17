import type { ReferenceNumberCounter } from '@prisma/client';

/**
 * Persistence for the Reference Number Counter aggregate -- the per-year
 * sequence Trigger 6 increments transactionally on every journal entry
 * insert (implementation rule 5, triggers.sql). Read-only, deliberately:
 * Trigger 6 is the sole writer, and no application code may bypass it to
 * assign or mutate a sequence number directly (Reference Number Service's
 * own file comment: "Never generates a reference number; that is
 * exclusively DB Trigger 6's job").
 *
 * Not to be confused with looking up a journal entry BY its reference
 * number -- that's a journal-entry query (JournalRepository.
 * findByReferenceNumber), not a counter-table concern, and reusing it here
 * would just be a duplicate query fragment.
 */
export interface ReferenceNumberRepository {
  findCounterForYear(year: number): Promise<ReferenceNumberCounter | null>;
}
