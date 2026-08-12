import type { IsoDateString, MoneyString } from '../common.js';

/** Money Deposit — "Add Money to an Account" (founder direction
 * 2026-08-12). Same shape/precedent as OfficeExpenseDto: a simple
 * dedicated register, every entry posts through the existing Journal/
 * Transaction Engine. `reason` decides the GL account behind the scenes
 * (schema.prisma's MoneyDeposit comment has the full mapping) — a
 * founder never picks an account directly. */

export type MoneyDepositReason =
  'OWNER_CAPITAL' | 'CLIENT_PAYMENT' | 'OTHER_INCOME' | 'FOUNDER_LOAN';

export interface MoneyDepositDto {
  id: string;
  date: IsoDateString;
  amount: MoneyString;
  moneyAccountId: string;
  reason: MoneyDepositReason;
  /** Which founder — required for OWNER_CAPITAL/FOUNDER_LOAN, null otherwise. */
  relatedFounderId: string | null;
  note: string | null;
  journalEntryId: string;
  createdByFounderId: string;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface CreateMoneyDepositInputDto {
  /** YYYY-MM-DD; defaults to today. */
  date?: string;
  amount: string;
  moneyAccountId: string;
  reason: MoneyDepositReason;
  /** Required when reason is OWNER_CAPITAL or FOUNDER_LOAN. */
  relatedFounderId?: string;
  note?: string;
}
