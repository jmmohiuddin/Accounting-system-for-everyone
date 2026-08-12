import type { MoneyDeposit, MoneyDepositReason } from '@prisma/client';

export interface CreateMoneyDepositInput {
  /** Defaults to today. */
  date?: Date;
  amount: string;
  moneyAccountId: string;
  reason: MoneyDepositReason;
  /** Required when reason is OWNER_CAPITAL or FOUNDER_LOAN — which
   * founder put in the capital / made the loan. */
  relatedFounderId?: string;
  note?: string;
  createdByFounderId: string;
}

export interface MoneyDepositListFilter {
  includeArchived?: boolean;
  moneyAccountId?: string;
}

/**
 * Money Deposit register — "Add Money to an Account" (founder direction
 * 2026-08-12, docs/governance/DECISIONS.md "Nimikh Business Management
 * System Direction"). Posts through the existing Journal/Transaction
 * Engine — never a second accounting ledger. `reason` decides the GL
 * account so a founder never has to pick one directly (see
 * MoneyDepositServiceImpl's own mapping).
 */
export interface MoneyDepositService {
  /** Atomic: creates the register row AND posts its journal entry in one
   * database transaction (same discipline as Office Expense). */
  createMoneyDeposit(input: CreateMoneyDepositInput): Promise<MoneyDeposit>;
  listMoneyDeposits(filter?: MoneyDepositListFilter): Promise<MoneyDeposit[]>;
  /** Throws NotFoundError when no such Money Deposit exists. */
  getMoneyDeposit(id: string): Promise<MoneyDeposit>;
  archiveMoneyDeposit(id: string): Promise<void>;
}
