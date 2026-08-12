import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { MoneyDepositRepository } from '../money-deposit-repository/types.js';

/** Everything a Money Deposit write needs, all scoped to the SAME open
 * database transaction -- mirrors OfficeExpenseWriteContext exactly. */
export interface MoneyDepositWriteContext extends JournalWriteContext {
  moneyDepositRepository: MoneyDepositRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for the one composed atomic
 * write a Money Deposit needs: post its journal entry and create the
 * Money Deposit row referencing it. Mirrors OfficeExpenseUnitOfWork --
 * same "keep repositories, CRUD services, and UnitOfWork separate"
 * precedent standing since the Client Due/Vendor Due round (2026-07-23).
 */
export interface MoneyDepositUnitOfWork {
  runSerializable<T>(fn: (ctx: MoneyDepositWriteContext) => Promise<T>): Promise<T>;
}
