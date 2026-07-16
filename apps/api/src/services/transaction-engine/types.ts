import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type {
  InvestCapitalInput,
  RecordAssetConversionInput,
  RecordExpenseInput,
  RecordIncomeInput,
  RecordTransferInput,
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
 */
export interface TransactionEngine {
  recordExpense(input: RecordExpenseInput): Promise<JournalEntryWithLines>;
  recordIncome(input: RecordIncomeInput): Promise<JournalEntryWithLines>;
  recordTransfer(input: RecordTransferInput): Promise<JournalEntryWithLines>;
  recordAssetConversion(input: RecordAssetConversionInput): Promise<JournalEntryWithLines>;
  investCapital(input: InvestCapitalInput): Promise<JournalEntryWithLines>;
  returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines>;
  withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines>;
}
