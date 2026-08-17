import { Prisma } from '@prisma/client';
import { creditNormalLine, debitNormalLine } from '../shared/signed-amount-line.js';
import type { JournalLineInput } from '../journal-posting/types.js';
import type { ClosingPlan, OwnerDrawingsMovement, TemporaryAccountMovement } from './types.js';

/**
 * The four closing steps (FR-142, Document 1 §3.7, TR §5.7), as pure
 * functions of already-read balances — no database, no resolver, no
 * transaction. Extracted so the arithmetic that decides where a year's
 * profit lands can be tested directly against hand-computed figures, the
 * same way equity-engine/rounding.ts is.
 *
 * ── Arrow notation is banned in this file ────────────────────────────────
 *
 * "revenue → Income Summary" reads as "closed INTO" to an accountant and as
 * "debit → credit" to an engineer, and two of the four steps invert between
 * those two readings. Every step below is therefore stated only as explicit
 * debits and credits:
 *
 *   | Step | Debit                              | Credit                            |
 *   | 1    | Each revenue account, at its balance | Income Summary                   |
 *   | 2    | Income Summary                      | Each expense account, at its balance |
 *   | 3a   | Income Summary (a PROFIT)           | Retained Earnings                 |
 *   | 3b   | Retained Earnings (a LOSS)          | Income Summary                    |
 *   | 4    | Retained Earnings                   | Each owner's Drawings account     |
 *
 * ── Two helpers, read as "signed debit" and "signed credit" ─────────────
 *
 * `debitNormalLine(id, x)` emits a debit of `x` when `x >= 0` and a credit
 * of `|x|` when it is negative; `creditNormalLine` is its mirror. Their
 * names describe the account side they are usually reached for, but what
 * they actually compute is a SIGNED debit and a signed credit, which is
 * exactly what closing needs: a contra-revenue account (4910 Sales Returns
 * is REVENUE-typed and carries a debit balance) closes with a credit, and
 * the identical line-building code has to produce it without a branch.
 *
 * ── The sign convention, derived and never assumed ──────────────────────
 *
 * A temporary account's `normalMovement` is positive when it sits on its
 * own normal side. Zeroing it always means posting that amount on the
 * OPPOSITE side:
 *
 *   credit-normal (REVENUE, and OWNER_DRAWINGS in this chart)  → signed DEBIT
 *   debit-normal  (EXPENSE, and a textbook Drawings account)   → signed CREDIT
 *
 * That rule reproduces the table above exactly, in both directions, for
 * both drawings conventions — see `distributionOf` for why that matters
 * here specifically.
 */

const { Decimal } = Prisma;
const ZERO = new Decimal(0);

/** Amount withdrawn in the period, expressed as `debit - credit` whichever
 * way the account's normal side points.
 *
 * This is the one place the OWNER_DRAWINGS sign question is settled, and it
 * is settled by reading the account's `type`, never by assuming a
 * convention. N-FOS binds OWNER_DRAWINGS to the per-founder Profit Share
 * accounts (3110/3210), which are CREDIT-normal — the opposite of the
 * textbook debit-normal contra-equity Drawings account. A withdrawal debits
 * the account either way, so `debit - credit` is positive for a withdrawal
 * under both conventions, and step 4's "credit each owner's Drawings
 * account" zeroes it under both. Assuming the textbook direction would
 * invert every distribution in this chart and silently break INV-09.
 */
export function distributionOf(movement: TemporaryAccountMovement): Prisma.Decimal {
  return movement.debitNormal ? movement.normalMovement : movement.normalMovement.negated();
}

function sum(amounts: Prisma.Decimal[]): Prisma.Decimal {
  return amounts.reduce((total, amount) => total.plus(amount), ZERO);
}

/** A line is only emitted for a non-zero amount: Journal Posting Service
 * rejects a line that is neither a debit nor a credit, and a zero-movement
 * account has nothing to close. */
function nonZero(lines: (JournalLineInput | null)[]): JournalLineInput[] {
  return lines.filter((line): line is JournalLineInput => line !== null);
}

function signedDebit(
  accountId: string,
  amount: Prisma.Decimal,
  extra?: { founderId?: string },
): JournalLineInput | null {
  return amount.isZero() ? null : debitNormalLine(accountId, amount, extra);
}

function signedCredit(
  accountId: string,
  amount: Prisma.Decimal,
  extra?: { founderId?: string },
): JournalLineInput | null {
  return amount.isZero() ? null : creditNormalLine(accountId, amount, extra);
}

/**
 * STEP 1 — Close revenue.
 *   DEBIT  each revenue account, at its balance
 *   CREDIT Income Summary
 */
export function buildCloseRevenueLines(
  revenues: TemporaryAccountMovement[],
  incomeSummaryAccountId: string,
): JournalLineInput[] {
  const total = sum(revenues.map((r) => r.normalMovement));
  return nonZero([
    ...revenues.map((r) => signedDebit(r.accountId, r.normalMovement)),
    // Omitted when the revenue accounts net to zero against each other (a
    // period whose only revenue activity was a sales return, say). The
    // entry still balances without it, and a zero line would be rejected.
    signedCredit(incomeSummaryAccountId, total),
  ]);
}

/**
 * STEP 2 — Close expenses.
 *   DEBIT  Income Summary
 *   CREDIT each expense account, at its balance
 */
export function buildCloseExpenseLines(
  expenses: TemporaryAccountMovement[],
  incomeSummaryAccountId: string,
): JournalLineInput[] {
  const total = sum(expenses.map((e) => e.normalMovement));
  return nonZero([
    signedDebit(incomeSummaryAccountId, total),
    ...expenses.map((e) => signedCredit(e.accountId, e.normalMovement)),
  ]);
}

/**
 * STEP 3 — Close Income Summary into Retained Earnings.
 *   3a, a PROFIT (netIncome > 0): DEBIT  Income Summary, CREDIT Retained Earnings
 *   3b, a LOSS   (netIncome < 0): DEBIT  Retained Earnings, CREDIT Income Summary
 *
 * Both branches fall out of the same two signed lines, which is the point:
 * a hand-written `if (profit) ... else ...` is where the direction gets
 * inverted, and this step is one of the two FR-142 calls out as inverting
 * between readings. Written signed, there is no branch to get backwards.
 */
export function buildCloseIncomeSummaryLines(
  netIncome: Prisma.Decimal,
  incomeSummaryAccountId: string,
  retainedEarningsAccountId: string,
): JournalLineInput[] {
  return nonZero([
    signedDebit(incomeSummaryAccountId, netIncome),
    signedCredit(retainedEarningsAccountId, netIncome),
  ]);
}

/**
 * STEP 4 — Close distributions.
 *   DEBIT  Retained Earnings
 *   CREDIT each owner's Drawings account, at its balance
 *
 * Retained Earnings is reduced by the total withdrawn; each owner's
 * drawings account is credited back to zero. This is the step INV-09's
 * direction hinges on: ΔRetained Earnings = Net Income − Distributions, so
 * a distribution must REDUCE retained earnings. Inverting it would still
 * balance, still zero the drawings accounts, and be silently wrong.
 */
export function buildCloseDistributionLines(
  drawings: OwnerDrawingsMovement[],
  retainedEarningsAccountId: string,
): JournalLineInput[] {
  const total = sum(drawings.map((d) => d.distribution));
  return nonZero([
    signedDebit(retainedEarningsAccountId, total),
    ...drawings.map((d) => signedCredit(d.accountId, d.distribution, { founderId: d.founderId })),
  ]);
}

/** Assembles the totals every step and every verification check reads, in
 * one place, so no two of them can compute net income slightly differently. */
export function buildClosingPlan(
  revenues: TemporaryAccountMovement[],
  expenses: TemporaryAccountMovement[],
  drawings: OwnerDrawingsMovement[],
): ClosingPlan {
  const totalRevenue = sum(revenues.map((r) => r.normalMovement));
  const totalExpense = sum(expenses.map((e) => e.normalMovement));
  return {
    revenues,
    expenses,
    drawings,
    totalRevenue,
    totalExpense,
    netIncome: totalRevenue.minus(totalExpense),
    totalDistributions: sum(drawings.map((d) => d.distribution)),
  };
}
