import type { JournalEntry, JournalLine } from '@prisma/client';

export type StatementLine = JournalLine & { journalEntry: JournalEntry };

/**
 * Persistence for report-specific composed reads -- queries shaped
 * entirely around producing a report, distinct from the general-purpose
 * entity lookups AccountRepository/FounderRepository/JournalLineRepository
 * already cover. Trial Balance needs only a plain account listing (reuses
 * AccountRepository directly, no duplicate method here); the Founder
 * Equity Statement's running-balance view is the one genuinely
 * report-specific shape, so it's the only method this repository has.
 */
export interface ReportRepository {
  /** Every journal line touching one account, joined with its parent entry
   * and ordered for a running-balance statement (business-effective date,
   * then server-assigned insertion order as the tiebreaker). */
  findStatementLinesForAccount(accountId: string): Promise<StatementLine[]>;
}
