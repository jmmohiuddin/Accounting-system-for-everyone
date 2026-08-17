import type { JournalEntry, JournalLine } from '@prisma/client';

export type StatementLine = JournalLine & { journalEntry: JournalEntry };

/**
 * A sibling line of the same entry, with just enough of its account to
 * NAME it. This is what makes a ledger's counter-account column answerable
 * — "what was the other side of this?" — and it is deliberately part of
 * the same read rather than a follow-up query per line: a ledger of a few
 * hundred rows would otherwise issue a few hundred round trips to print
 * one column.
 */
export type LedgerCounterLine = JournalLine & {
  account: { id: string; code: string; name: string };
};

/** One posting to an account, with its entry and every line of that entry. */
export type LedgerLine = JournalLine & {
  journalEntry: JournalEntry & { lines: LedgerCounterLine[] };
};

/**
 * `accountIds` omitted means every account — which is exactly what the
 * cross-account General Ledger (FR-52) asks for, and why this takes a set
 * rather than a single id: one query answers both the per-account ledger
 * and the whole-chart one, and the two therefore cannot disagree about
 * which lines belong in a period.
 */
export interface LedgerLineFilter {
  accountIds?: string[];
  /** Inclusive, on the business-effective `entryDate` — never on
   * `serverCreatedAt`. A ledger for June must contain a June entry that
   * was recorded in July, and must not contain a July entry recorded in
   * June. */
  from?: Date;
  to?: Date;
}

/**
 * Persistence for report-specific composed reads -- queries shaped
 * entirely around producing a report, distinct from the general-purpose
 * entity lookups AccountRepository/FounderRepository/JournalLineRepository
 * already cover. Trial Balance needs only a plain account listing (reuses
 * AccountRepository directly, no duplicate method here); the Founder
 * Equity Statement's running-balance view and the ledger's counter-account
 * join are the genuinely report-specific shapes.
 */
export interface ReportRepository {
  /** Every journal line touching one account, joined with its parent entry
   * and ordered for a running-balance statement (business-effective date,
   * then server-assigned insertion order as the tiebreaker). */
  findStatementLinesForAccount(accountId: string): Promise<StatementLine[]>;

  /**
   * Every journal line matching `filter`, each carrying its entry and that
   * entry's other lines, in LEDGER order: business-effective date, then
   * server-assigned insertion order, then line id.
   *
   * The third sort key is not decoration. The first two can tie — two
   * lines of the SAME entry share both — and a ledger whose row order
   * varied between two reads of identical data would produce a running
   * balance that moved around, which is the one thing a running balance
   * may never do.
   */
  findLedgerLines(filter: LedgerLineFilter): Promise<LedgerLine[]>;
}
