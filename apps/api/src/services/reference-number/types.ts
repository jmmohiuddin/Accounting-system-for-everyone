import type { JournalEntryWithLines } from '../journal-posting/types.js';

/**
 * Reference numbers (JE-2026-000001) are assigned entirely by DB Trigger 6
 * (apps/api/prisma/triggers.sql) — application code never generates or
 * assigns one itself (Development Specification, implementation rule 5).
 * This service is therefore deliberately thin: a lookup, not a generator.
 * Reserved for future phases: transaction numbers, timeline numbers,
 * invoice/expense/asset numbers (Architecture §22, Phase 2+) — none of
 * those exist yet in Phase 1A's schema.
 */
export interface ReferenceNumberService {
  findByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines | null>;
}
