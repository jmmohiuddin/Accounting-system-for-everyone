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

/**
 * The three owner-initiated movements of money into and out of equity
 * (Architecture §6). The only code path allowed to touch 31xx/32xx
 * accounts, per the Development Specification.
 *
 * There is deliberately no profit-allocation method here. Profit reaches
 * equity through exactly one path — Close Service's four-step close, which
 * drains Income Summary into Retained Earnings (FR-142). The retired
 * `allocateProfitOrLoss` drained the same account a second time; see the
 * implementation's class doc for why it is gone rather than merely unused.
 *
 * Deliberately does NOT re-implement any DB-trigger-enforced check (BR-25
 * capital-return cap, WD-02 profit floor) — those stay trigger-only, this
 * only constructs correctly-shaped entries and lets Journal Posting Service
 * surface a typed error if the trigger rejects one.
 */
export interface EquityEngine {
  contributeCapital(input: ContributeCapitalInput): Promise<JournalEntryWithLines>;
  returnCapital(input: ReturnCapitalInput): Promise<JournalEntryWithLines>;
  withdrawProfit(input: WithdrawProfitInput): Promise<JournalEntryWithLines>;
}
