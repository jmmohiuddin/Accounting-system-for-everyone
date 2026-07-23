import type { JournalLine, Prisma } from '@prisma/client';

export interface JournalLineCreateData {
  id: string;
  journalEntryId: string;
  accountId: string;
  debit: Prisma.Decimal | string | number;
  credit: Prisma.Decimal | string | number;
  moneyAccountId?: string;
  founderId?: string;
}

export interface DebitCreditTotals {
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

/**
 * Persistence for the Journal Line aggregate. No balance-sign convention,
 * normal-balance logic, or trigger-enforced rule lives here -- every caller
 * (Balance Engine, Financial Calculation Service) owns interpreting the
 * raw debit/credit totals this repository returns.
 *
 * `where` is a raw Prisma filter, not a repository-invented DSL --
 * consistent with how this codebase already exposes `Prisma.Decimal` and
 * other Prisma types directly in Service Layer DTOs (see
 * src/verification/balance-utils.ts); the alternative (a bespoke filter
 * type mirroring every Prisma where-clause shape two call sites already
 * need) would be an abstraction with no behavioral benefit.
 */
/** A journal line with just enough of its owning entry to matter for
 * matching (Bank Reconciliation, Architecture §12) — the entry's own
 * business-effective date. Not the full `JournalEntryWithLines` shape;
 * this is a lines-first query, the inverse of how Journal Query Service
 * reads. */
export type JournalLineWithEntryDate = JournalLine & { journalEntry: { entryDate: Date } };

export interface JournalLineRepository {
  create(data: JournalLineCreateData): Promise<JournalLine>;
  aggregateDebitCredit(where: Prisma.JournalLineWhereInput): Promise<DebitCreditTotals>;
  /** Same "raw Prisma filter, not a repository-invented DSL" contract as
   * `aggregateDebitCredit` above. */
  findManyWithEntryDate(where: Prisma.JournalLineWhereInput): Promise<JournalLineWithEntryDate[]>;
}
