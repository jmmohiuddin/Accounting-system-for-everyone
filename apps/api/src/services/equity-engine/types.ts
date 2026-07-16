import type { Prisma } from '@prisma/client';
import type { JournalEntryWithLines } from '../journal-posting/types.js';

interface MoneyMovingEquityInput {
  founderId: string;
  amount: Prisma.Decimal | string | number;
  moneyAccountId: string;
  createdByFounderId: string;
  entryDate?: Date;
}

export type ContributeCapitalInput = MoneyMovingEquityInput;
export type ReturnCapitalInput = MoneyMovingEquityInput;
export type WithdrawProfitInput = MoneyMovingEquityInput;

export interface AllocateProfitOrLossInput {
  /** Positive for a profit, negative for a loss. Never zero — a zero-net
   * event has nothing to allocate (see the implementation's guard). */
  netAmount: Prisma.Decimal | string | number;
  /** The REVENUE/EXPENSE entry that triggered this sweep (Architecture
   * §7.3) — set as the new entry's sourceEntryId, which Trigger 4 (Atomic
   * Reversal, BR-26) uses to find and reverse this sweep automatically
   * when the source entry is later reversed. */
  sourceEntryId: string;
  createdByFounderId: string;
  entryDate?: Date;
}

/**
 * Capital, Profit Share, and the 50/50 allocation sweep (Architecture §6,
 * §7). The only code path allowed to touch 31xx/32xx accounts, per the
 * Development Specification. Deliberately does NOT re-implement any
 * DB-trigger-enforced check (BR-25 capital-return cap, WD-02 profit floor)
 * — those stay trigger-only, this only constructs correctly-shaped entries
 * and lets Journal Posting Service surface a typed error if the trigger
 * rejects one.
 */
export interface EquityEngine {
  contributeCapital(input: ContributeCapitalInput): Promise<JournalEntryWithLines>;
  returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines>;
  withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines>;
  allocateProfitOrLoss(input: AllocateProfitOrLossInput): Promise<JournalEntryWithLines>;
}
