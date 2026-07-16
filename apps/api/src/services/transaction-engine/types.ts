import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type {
  InvestCapitalInput,
  RecordAssetConversionInput,
  RecordClientPaymentInput,
  RecordExpenseInput,
  RecordIncomeInput,
  RecordSubscriptionPaymentInput,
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
 * recordSubscriptionPayment/recordVendorPayment/recordClientPayment are
 * Business Layer methods — they know a subscription/vendor/client name,
 * nothing about accounting — and delegate entirely to recordExpense/
 * recordIncome (the Accounting Layer) for the actual posting. Phase 1A has
 * no Subscription/Vendor/Client domain tables yet (Phase 2 scope); these
 * will grow a real relation later without the accounting behavior
 * underneath ever changing.
 */
export interface TransactionEngine {
  recordExpense(input: RecordExpenseInput): Promise<JournalEntryWithLines>;
  recordIncome(input: RecordIncomeInput): Promise<JournalEntryWithLines>;
  recordTransfer(input: RecordTransferInput): Promise<JournalEntryWithLines>;
  recordAssetConversion(input: RecordAssetConversionInput): Promise<JournalEntryWithLines>;
  investCapital(input: InvestCapitalInput): Promise<JournalEntryWithLines>;
  returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines>;
  withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines>;
  recordSubscriptionPayment(input: RecordSubscriptionPaymentInput): Promise<JournalEntryWithLines>;
  recordVendorPayment(input: RecordVendorPaymentInput): Promise<JournalEntryWithLines>;
  recordClientPayment(input: RecordClientPaymentInput): Promise<JournalEntryWithLines>;
}
