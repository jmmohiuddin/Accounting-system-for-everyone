import type { MoneyAccountType, Prisma } from '@prisma/client';
import type { CreateMoneyAccountInput, RenameMoneyAccountInput } from './schemas.js';

export interface MoneyAccountWithBalance {
  id: string;
  type: MoneyAccountType;
  name: string;
  archivedAt: Date | null;
  balance: Prisma.Decimal;
}

/**
 * Bank/Wallet/Cash instances (Architecture §2.2). No hard delete anywhere
 * (DL-01) — `archive` sets `archivedAt`, never removes the row (its
 * journal_lines history must survive forever, immutably).
 */
export interface MoneyAccountService {
  create(input: CreateMoneyAccountInput): Promise<MoneyAccountWithBalance>;
  list(includeArchived?: boolean): Promise<MoneyAccountWithBalance[]>;
  getById(id: string): Promise<MoneyAccountWithBalance>;
  archive(id: string): Promise<void>;
  rename(id: string, input: RenameMoneyAccountInput): Promise<MoneyAccountWithBalance>;
}
