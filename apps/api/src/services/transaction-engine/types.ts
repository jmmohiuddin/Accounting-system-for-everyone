import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type {
  InvestCapitalInput,
  RecordClientPaymentInput,
  RecordExpenseInput,
  RecordIncomeInput,
  RecordTransferInput,
  RecordVendorPaymentInput,
  ReturnCapitalInput,
  WithdrawProfitInput,
} from './schemas.js';

/**
 * Converts every founder-facing action into the correctly-shaped journal
 * entry (Architecture §2.3's action table). No business module may bypass
 * this — every feature that produces accounting entries goes through
 * Transaction Engine, which itself posts only through Journal Posting
 * Service (directly for non-equity actions) or Equity Engine (for the
 * three founder-equity actions, since Transaction Engine itself is not
 * allowed to touch 31xx/32xx accounts — that stays Equity Engine's
 * exclusive responsibility).
 *
 * Two-layer module architecture (DECISIONS.md, 2026-07-16):
 * recordVendorPayment/recordClientPayment are Business Layer methods —
 * they know a vendor/client name, nothing about accounting — and delegate
 * entirely to recordExpense/recordIncome (the Accounting Layer) for the
 * actual posting. `recordSubscriptionPayment` was this shape's third
 * member until the Subscriptions & Renewals Register (Architecture §15,
 * founder decision 2026-07-30) became the sole, canonical path for
 * subscription renewals — removed here, not hidden, so the ledger and
 * the register can never diverge (see SubscriptionService.markRenewed).
 */
export interface TransactionEngine {
  recordExpense(input: RecordExpenseInput): Promise<JournalEntryWithLines>;
  recordIncome(input: RecordIncomeInput): Promise<JournalEntryWithLines>;
  recordTransfer(input: RecordTransferInput): Promise<JournalEntryWithLines>;
  investCapital(input: InvestCapitalInput): Promise<JournalEntryWithLines>;
  returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines>;
  withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines>;
  recordVendorPayment(input: RecordVendorPaymentInput): Promise<JournalEntryWithLines>;
  recordClientPayment(input: RecordClientPaymentInput): Promise<JournalEntryWithLines>;
}
