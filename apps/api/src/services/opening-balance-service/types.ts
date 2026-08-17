import type { Prisma } from '@prisma/client';

/** One account's balance as the business already holds it, on the day it
 * migrates in. Exactly one side is given, matching the account's own normal
 * balance in the ordinary case — an abnormal opening balance is allowed
 * (AC-054 says an abnormal balance is a signal, not necessarily an error). */
export interface OpeningBalanceLineInput {
  accountId: string;
  /** Decimal string. Exactly one of debit/credit must be non-zero. */
  debit?: string;
  credit?: string;
  /** Required when the account is a money-location GL account, so the
   * location's own live balance starts correct rather than merely the GL
   * account's. Without it the money location reads zero while the ledger
   * says otherwise. */
  moneyAccountId?: string;
}

export interface OpeningBalanceInput {
  /** The day before the first period the business will keep books in this
   * system — the balances are its position at the END of that day. */
  asOfDate: Date;
  lines: OpeningBalanceLineInput[];
  createdByFounderId: string;
}

export interface OpeningBalancePreview {
  totalDebit: string;
  totalCredit: string;
  /** `totalDebit − totalCredit`. Zero when the submitted balances already
   * balance, which for a business with well-kept prior books they will. */
  difference: string;
  balances: boolean;
  /** The amount and side that would be posted to the suspense account to
   * make the entry balance, or null when nothing is needed. */
  suspense: { side: 'DEBIT' | 'CREDIT'; amount: string } | null;
}

export interface OpeningBalanceResult extends OpeningBalancePreview {
  journalEntryId: string;
  referenceNumber: string;
  /** Present only when the suspense account was used — a task the user must
   * come back and resolve (FR-06). Stated as a sentence, because a bare
   * number in a clearing account tells the user nothing about what to do. */
  unresolvedTask: string | null;
}

/**
 * The opening-balance wizard (FR-06, AC-189).
 *
 * A business migrating into this system does not start at zero — it starts
 * with whatever it already owns and owes. Without this, its first Balance
 * Sheet is simply wrong, and every ratio derived from it is wrong with it.
 *
 * `OPENING_BALANCE` has existed as an entry type since Phase 1A and **has
 * never been posted** — one of the five entry types the audit found unused.
 * This is what posts it.
 */
export interface OpeningBalanceService {
  /** Compute the totals and the suspense amount WITHOUT posting, so the
   * wizard can show the user what will happen before it happens. */
  preview(lines: OpeningBalanceLineInput[]): OpeningBalancePreview;

  /** Post the single balanced opening entry. */
  post(input: OpeningBalanceInput): Promise<OpeningBalanceResult>;

  /** The current suspense balance — non-zero means an opening balance was
   * accepted with a difference that still has to be explained. */
  outstandingSuspense(): Promise<Prisma.Decimal>;
}
