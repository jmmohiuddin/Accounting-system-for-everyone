import { Prisma } from '@prisma/client';
import type { AccountRole, CreditNoteKind, JournalEntryType } from '@prisma/client';
import type { JournalLineInput } from '../journal-posting/types.js';

/**
 * THE ACCRUAL POSTING RULES for Client Due (Document 1 §3; audit findings
 * AUD-03 / C-05).
 *
 * Everything here is PURE — it proposes journal lines and computes nothing
 * else. No database, no id generation, no account lookup: an account
 * arrives already resolved BY ROLE (R-11/TR-COA-01 — no code is ever
 * hard-coded, and none is spelled anywhere in this file). Principle A1 is
 * intact: these are proposals, and JournalPostingService remains the only
 * thing that writes an entry.
 *
 * Pure and separately exported so R-06 can be met the only way it should
 * be: a test that asserts the exact debit and credit of every line against
 * a hand-computed expectation, with no database in the way.
 *
 * ── What actually changed, and why it matters ────────────────────────────
 *
 * The system was structurally CASH-BASIS. An invoice never posted; revenue
 * was recognized when cash ARRIVED. So `1200 Accounts Receivable` carried a
 * permanently zero balance and no correct Balance Sheet was possible.
 *
 * Under accrual:
 *   ISSUING an invoice     debit Accounts Receivable (gross)
 *                          credit revenue per line (net)
 *                          credit TAX_PAYABLE (the VAT portion)
 *   RECEIVING a payment    debit the money location
 *                          credit Accounts Receivable
 *   A CREDIT NOTE          debit Bad Debt Expense / Sales Returns /
 *                            Sales Discounts
 *                          credit Accounts Receivable
 *
 * The second one is the rule that reverses previous behaviour and the one
 * most easily got wrong: a customer payment is NOT new revenue (AC-106).
 * The revenue was recognized when the invoice was issued; recognizing it
 * again on receipt would count the same sale twice. That is why nothing in
 * `buildReceiptSettlementLines` touches a revenue account at all.
 */

/** The two accounts every receivables posting resolves by role. Passed in
 * as already-resolved ids rather than looked up here, so this module stays
 * pure and the service keeps its single `accountResolver.resolve(role)`
 * call site per role. */
export interface ReceivablePostingAccounts {
  /** ACCOUNTS_RECEIVABLE. */
  receivableAccountId: string;
  /** TAX_PAYABLE — null when the invoice carries no VAT at all, so a
   * business that charges none never depends on the role being bound. */
  taxPayableAccountId: string | null;
}

/** One invoice line, reduced to the only two things the posting cares
 * about: how much, and which revenue account it credits. The service
 * resolves the fallback (a line with no `revenueAccountId` of its own uses
 * the INVOICE's) before calling — this module never sees a null. */
export interface RevenueLineSource {
  amount: Prisma.Decimal;
  revenueAccountId: string;
}

/**
 * A credit note debits a different account depending on WHY the customer
 * no longer owes the money, and each is bound by role (R-11):
 *   - they will never pay      → BAD_DEBT_EXPENSE (AC-109, FR-77)
 *   - goods/services returned  → SALES_RETURNS    (AC-105a)
 *   - a discount granted later → SALES_DISCOUNTS  (AC-105c)
 *
 * Both SALES_ accounts are contra-revenue (seeded as REVENUE-type in the
 * chart), so debiting them REDUCES revenue rather than raising an expense —
 * which is exactly the distinction between "we sold less" and "we lost
 * money we had earned."
 */
export const CREDIT_NOTE_ACCOUNT_ROLE: Readonly<Record<CreditNoteKind, AccountRole>> = {
  BAD_DEBT_WRITE_OFF: 'BAD_DEBT_EXPENSE',
  SALES_RETURN: 'SALES_RETURNS',
  SALES_DISCOUNT: 'SALES_DISCOUNTS',
};

/**
 * The entry type follows the account family being debited, since the
 * JournalEntryType enum has no dedicated credit-note member: a write-off
 * raises an EXPENSE, a return or discount reduces REVENUE. Nothing
 * enforces this at the database level (Trigger 2 restricts EQUITY accounts
 * only) — it is a reporting/classification choice, stated here once rather
 * than inline at the call site.
 */
export const CREDIT_NOTE_ENTRY_TYPE: Readonly<Record<CreditNoteKind, JournalEntryType>> = {
  BAD_DEBT_WRITE_OFF: 'EXPENSE',
  SALES_RETURN: 'REVENUE',
  SALES_DISCOUNT: 'REVENUE',
};

/**
 * ISSUING AN INVOICE — debit Accounts Receivable for the GROSS amount,
 * credit each line's revenue account for its NET share, credit TAX_PAYABLE
 * for the VAT.
 *
 * ── The rounding discipline, moved here ─────────────────────────────────
 *
 * The old cash-basis receipt path split a gross amount into revenue and VAT
 * by rounding the VAT portion to 2dp and deriving revenue by SUBTRACTION,
 * so the two always summed back to gross exactly rather than drifting by a
 * cent. That discipline is correct and is kept, unchanged — it has simply
 * moved to where it now belongs, the moment the split is actually made.
 *
 * Here it is even tighter, and deliberately so. `vatAmount` arrives already
 * rounded to 2dp, at whatever rate the caller applied. This module takes the
 * tax AMOUNT as an input and has never known a rate — which makes it the
 * one part of the receivables path that already satisfies FR-210 in full,
 * and the reason the M22 tax module will need no change here whatsoever.
 * The gross is defined as `subtotal + vatAmount`, so the revenue side IS
 * the subtraction
 * `gross - vat = subtotal` — exact by construction, never a second
 * rounding. And because every line amount is itself an exact 2dp figure
 * whose sum is the subtotal, splitting the credit across several revenue
 * accounts re-partitions that same exact total; it cannot introduce a
 * rounding difference either. The entry therefore balances to the cent
 * without any residual-adjustment step, which is why none exists.
 *
 * Lines sharing a revenue account are merged into ONE credit line, in
 * first-appearance order — an invoice with four lines against one category
 * posts one credit, not four identical-account credits, matching how every
 * other engine in this codebase composes an entry.
 */
export function buildInvoiceIssueLines(
  lines: RevenueLineSource[],
  vatAmount: Prisma.Decimal,
  accounts: ReceivablePostingAccounts,
): JournalLineInput[] {
  const netByAccount = new Map<string, Prisma.Decimal>();
  for (const line of lines) {
    const running = netByAccount.get(line.revenueAccountId) ?? new Prisma.Decimal(0);
    netByAccount.set(line.revenueAccountId, running.plus(line.amount));
  }

  const net = [...netByAccount.values()].reduce(
    (sum, amount) => sum.plus(amount),
    new Prisma.Decimal(0),
  );
  const gross = net.plus(vatAmount);

  return [
    // Debit first — Architecture's own worked examples list debit before
    // credit, and line order is not cosmetic here.
    { accountId: accounts.receivableAccountId, debit: gross },
    ...[...netByAccount.entries()].map(([accountId, amount]) => ({ accountId, credit: amount })),
    // The VAT collected on the client's behalf is a LIABILITY, not revenue,
    // and it becomes one the moment the invoice is issued — not when the
    // client eventually pays. Resolved (and this line emitted) only when
    // there is VAT to split off.
    ...(vatAmount.greaterThan(0) && accounts.taxPayableAccountId
      ? [{ accountId: accounts.taxPayableAccountId, credit: vatAmount }]
      : []),
  ];
}

/**
 * A CUSTOMER PAYS — debit the money location, credit Accounts Receivable.
 *
 * NOT revenue (AC-106). This is the single most important line of this
 * whole change: the revenue was already recognized when the invoice was
 * issued, and crediting a revenue account here as well would report the
 * same sale twice. Cash simply replaces a receivable; total assets are
 * unchanged, and the P&L does not move at all.
 */
export function buildReceiptSettlementLines(
  amount: Prisma.Decimal,
  moneyGLAccountId: string,
  moneyAccountId: string,
  receivableAccountId: string,
): JournalLineInput[] {
  return [
    { accountId: moneyGLAccountId, debit: amount, moneyAccountId },
    { accountId: receivableAccountId, credit: amount },
  ];
}

/**
 * A CREDIT NOTE — debit whichever account `CREDIT_NOTE_ACCOUNT_ROLE` names
 * for this kind, credit Accounts Receivable. No cash moves; the customer
 * simply owes less.
 */
export function buildCreditNoteLines(
  amount: Prisma.Decimal,
  contraAccountId: string,
  receivableAccountId: string,
): JournalLineInput[] {
  return [
    { accountId: contraAccountId, debit: amount },
    { accountId: receivableAccountId, credit: amount },
  ];
}
