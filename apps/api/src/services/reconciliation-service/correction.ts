import { Prisma } from '@prisma/client';
import type { JournalLineInput } from '../journal-posting/types.js';

/** The minimal shape of an existing journal line this module needs to
 * build a corrected replacement from — deliberately narrow (not the full
 * Prisma JournalLine) so this stays trivially unit-testable. */
export interface ExistingJournalLine {
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  moneyAccountId: string | null;
  founderId: string | null;
}

/**
 * Builds the corrected replacement entry's lines for a WRONG_AMOUNT
 * resolution (Architecture §12.2; founder decision 2026-07-21: "same
 * accounting rule as Wrong Date — reverse the original, post a corrected
 * replacement, never edit historical journals").
 *
 * Every journal entry this system ever posts is either a simple
 * two-equal-line entry (one line on the reconciled Money Account, one
 * offsetting line — Expense/Income/Capital/Withdrawal/Vendor/Client/
 * Subscription payments) or a Transfer (two equal-magnitude money-account
 * lines). In both shapes, every line's magnitude is the SAME transaction
 * value, not independently-sized figures — so scaling every line by the
 * ratio (corrected amount / original amount) keeps the entry balanced by
 * construction, without needing to know which specific entry type this
 * is. If a future entry shape ever violated that assumption, Trigger 1
 * (Journal Balance) would reject the resulting unbalanced entry outright
 * — a safe failure, never a silent miscalculation.
 */
export function buildCorrectedLines(
  originalLines: ExistingJournalLine[],
  moneyAccountId: string,
  correctedAbsoluteAmount: Prisma.Decimal,
): JournalLineInput[] {
  const moneyLine = originalLines.find((line) => line.moneyAccountId === moneyAccountId);
  if (!moneyLine) {
    throw new Error(
      `Original entry has no line touching Money Account ${moneyAccountId} — cannot compute a correction`,
    );
  }
  const originalMagnitude = moneyLine.debit.greaterThan(0) ? moneyLine.debit : moneyLine.credit;
  if (originalMagnitude.isZero()) {
    throw new Error(
      'Original Money Account line has a zero amount — cannot compute a correction ratio',
    );
  }

  const factor = correctedAbsoluteAmount.dividedBy(originalMagnitude);
  return originalLines.map((line) => ({
    accountId: line.accountId,
    debit: line.debit.mul(factor).toDecimalPlaces(2),
    credit: line.credit.mul(factor).toDecimalPlaces(2),
    moneyAccountId: line.moneyAccountId ?? undefined,
    founderId: line.founderId ?? undefined,
  }));
}

/** WRONG_DATE's replacement lines are identical in every amount — only
 * the entry's date changes. Kept as its own named function (rather than
 * calling buildCorrectedLines with a no-op ratio) so the two code paths
 * read as the two distinct §12.2 rows they are. */
export function copyLinesUnchanged(originalLines: ExistingJournalLine[]): JournalLineInput[] {
  return originalLines.map((line) => ({
    accountId: line.accountId,
    debit: line.debit,
    credit: line.credit,
    moneyAccountId: line.moneyAccountId ?? undefined,
    founderId: line.founderId ?? undefined,
  }));
}
