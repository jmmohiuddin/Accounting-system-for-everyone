import type { Prisma } from '@prisma/client';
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
