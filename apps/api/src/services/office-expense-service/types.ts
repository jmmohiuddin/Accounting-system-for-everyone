import type { OfficeExpense } from '@prisma/client';

export interface CreateOfficeExpenseInput {
  /** Defaults to today. */
  date?: Date;
  category: string;
  description?: string;
  amount: string;
  moneyAccountId: string;
  responsiblePerson: string;
  note?: string;
  createdByFounderId: string;
}

export interface OfficeExpenseListFilter {
  includeArchived?: boolean;
  moneyAccountId?: string;
}

/**
 * Office Expense Register (founder decision 2026-08-09). Posts through the
 * existing Journal/Transaction Engine (recordExpense's exact two-line
 * EXPENSE shape) — never a second accounting ledger. No file/receipt
 * upload in V1 (Documents Vault's job, deliberately deferred).
 */
export interface OfficeExpenseService {
  /** Atomic: creates the register row AND posts its journal entry in one
   * database transaction (same discipline as Asset acquisition/
   * Subscription renewal). */
  createOfficeExpense(input: CreateOfficeExpenseInput): Promise<OfficeExpense>;
  listOfficeExpenses(filter?: OfficeExpenseListFilter): Promise<OfficeExpense[]>;
  /** Throws NotFoundError when no such Office Expense exists. */
  getOfficeExpense(id: string): Promise<OfficeExpense>;
  archiveOfficeExpense(id: string): Promise<void>;
}
