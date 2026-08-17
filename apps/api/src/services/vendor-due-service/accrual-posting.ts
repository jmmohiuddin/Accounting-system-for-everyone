import type { AccountRole, JournalEntryType, Prisma, VendorCreditNoteKind } from '@prisma/client';
import type { JournalLineInput } from '../journal-posting/types.js';

/**
 * THE ACCRUAL POSTING RULES for Vendor Due (Document 1 §3; audit findings
 * AUD-03 / C-05) — the payables mirror of
 * client-due-service/accrual-posting.ts, and pure for the same reason:
 * R-06 requires a test asserting the exact debit and credit of every line
 * against a hand-computed expectation, and that is only honest with no
 * database in the way.
 *
 * Accounts arrive already resolved BY ROLE (R-11/TR-COA-01); no account
 * code is spelled anywhere in this file. Principle A1 is intact —
 * these functions propose lines, JournalPostingService writes them.
 *
 *   RECORDING a bill    debit the expense category
 *                       credit Accounts Payable
 *   PAYING a bill       debit Accounts Payable
 *                       credit the money location
 *   VENDOR CREDIT NOTE  debit Accounts Payable
 *                       credit the contra-expense account
 *
 * The second is the rule that reverses previous behaviour: paying a
 * supplier is NOT a new expense (AC-111). The expense was recognized when
 * the bill was recorded; recognizing it again on payment would report the
 * same cost twice. Nothing in `buildPaymentSettlementLines` touches an
 * expense account at all.
 */

/**
 * RECORDING A BILL — debit the expense category, credit Accounts Payable.
 *
 * One debit line, for the bill's whole subtotal. Document 1 §3's table says
 * "expense category per line", and the receivables side genuinely does that
 * (InvoiceLine carries its own optional `revenueAccountId`); BillLine has
 * no account column at all in the frozen schema, so a bill's category is
 * chosen once, on the bill, and every line shares it. Splitting a bill
 * across expense categories would need a schema change, so it is not
 * pretended at here.
 *
 * No VAT step, unlike the invoice side: bills carry no VAT in this build
 * (founder decision 2026-07-23), so the payable equals the subtotal
 * exactly and there is no rounding to discipline.
 */
export function buildBillRecordLines(
  amount: Prisma.Decimal,
  expenseAccountId: string,
  payableAccountId: string,
): JournalLineInput[] {
  return [
    { accountId: expenseAccountId, debit: amount },
    { accountId: payableAccountId, credit: amount },
  ];
}

/**
 * PAYING A SUPPLIER — debit Accounts Payable, credit the money location.
 *
 * NOT an expense (AC-111). A liability is discharged with cash; both sides
 * of the Balance Sheet shrink and the P&L does not move.
 *
 * Still an outflow, so Trigger 3 (Two-Check Rule / BR-19) can genuinely
 * reject it when the money location does not hold enough — unchanged by
 * the accrual conversion, since the money line is identical to what the
 * old cash-basis posting produced.
 */
export function buildPaymentSettlementLines(
  amount: Prisma.Decimal,
  payableAccountId: string,
  moneyGLAccountId: string,
  moneyAccountId: string,
): JournalLineInput[] {
  return [
    { accountId: payableAccountId, debit: amount },
    { accountId: moneyGLAccountId, credit: amount, moneyAccountId },
  ];
}

/**
 * FR-87 — which contra-expense account each kind of vendor credit note
 * credits. Resolved BY ROLE (R-11); no code appears here.
 *
 * The payables mirror of CREDIT_NOTE_ACCOUNT_ROLE. Both roles have existed
 * in the enum since the semantic-roles migration with no account behind
 * them — `20260817180000` creates the two accounts, and this is their
 * first and only consumer.
 */
export const VENDOR_CREDIT_NOTE_ACCOUNT_ROLE: Readonly<Record<VendorCreditNoteKind, AccountRole>> =
  {
    PURCHASE_RETURN: 'PURCHASE_RETURNS',
    PURCHASE_DISCOUNT: 'PURCHASE_DISCOUNTS',
  };

/**
 * Both kinds post as EXPENSE, because both move a contra-EXPENSE account —
 * the same principle the receivables side states (the entry type follows
 * the account family being touched, since `JournalEntryType` has no
 * credit-note member). Nothing at the database level enforces this; Trigger
 * 2 constrains EQUITY accounts only. It is a classification choice, stated
 * once here rather than inline at the call site.
 */
export const VENDOR_CREDIT_NOTE_ENTRY_TYPE: Readonly<
  Record<VendorCreditNoteKind, JournalEntryType>
> = {
  PURCHASE_RETURN: 'EXPENSE',
  PURCHASE_DISCOUNT: 'EXPENSE',
};

/**
 * A VENDOR CREDIT NOTE — debit Accounts Payable, credit the contra-expense
 * account. No cash moves; the business simply owes less.
 *
 * ── Why it does NOT credit the original expense account ───────────────
 *
 * That is the tempting posting and it is wrong twice over.
 *
 * First, it restates a period that may already be closed. The bill's
 * expense was recognised when the bill was recorded, possibly months ago;
 * reaching back to reduce it changes a figure that has been reported on.
 * If the entry were dated back there Trigger 10 would refuse it outright,
 * and if it were dated today it would silently move a prior period's cost
 * into this one.
 *
 * Second, it loses the fact. "We were billed ৳10,000 and returned ৳2,000 of
 * it" and "we were billed ৳8,000" are different histories, and a business
 * with a lot of returns needs to be able to see them. Netting against the
 * original account makes the two indistinguishable.
 *
 * What actually happened is that the business owes less NOW — a
 * current-period fact — which is what the contra-expense account records.
 * Exactly the shape of `buildCreditNoteLines` on the receivables side,
 * with the debit and credit the other way round because AP is
 * credit-normal where AR is debit-normal.
 */
export function buildVendorCreditNoteLines(
  amount: Prisma.Decimal,
  payableAccountId: string,
  contraAccountId: string,
): JournalLineInput[] {
  return [
    { accountId: payableAccountId, debit: amount },
    { accountId: contraAccountId, credit: amount },
  ];
}
