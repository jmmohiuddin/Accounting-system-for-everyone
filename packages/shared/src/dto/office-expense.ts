import type { IsoDateString, MoneyString } from '../common.js';

/** Office Expense Register (founder decision 2026-08-09). A simple,
 * dedicated register — no file/receipt upload in V1 (Documents Vault's
 * job, deliberately deferred). Every entry posts through the existing
 * Journal/Transaction Engine to one fixed GL account (6900 Office
 * Expenses); `category` is free-text metadata only. */

export interface OfficeExpenseDto {
  id: string;
  date: IsoDateString;
  category: string;
  description: string | null;
  amount: MoneyString;
  moneyAccountId: string;
  responsiblePerson: string;
  note: string | null;
  journalEntryId: string;
  createdByFounderId: string;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface CreateOfficeExpenseInputDto {
  /** YYYY-MM-DD; defaults to today. */
  date?: string;
  category: string;
  description?: string;
  amount: string;
  moneyAccountId: string;
  responsiblePerson: string;
  note?: string;
}
