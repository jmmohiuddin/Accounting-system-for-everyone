import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { OfficeExpenseRepository } from '../office-expense-repository/types.js';

/** Everything an Office Expense write needs, all scoped to the SAME open
 * database transaction -- extends JournalWriteContext (not a separate,
 * parallel shape) so the exact same postWithinTransaction() call Journal
 * Posting Service already exposes for its own composed writes works
 * unmodified here too. Mirrors AssetWriteContext exactly. */
export interface OfficeExpenseWriteContext extends JournalWriteContext {
  officeExpenseRepository: OfficeExpenseRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for the one composed atomic
 * write an Office Expense needs: post the EXPENSE journal entry and
 * create the Office Expense row referencing it (founder decision
 * 2026-08-09: "It must use the existing Journal/Transaction Engine for
 * the actual financial posting... Do not create a second accounting
 * ledger"). Deliberately its own file, NOT generalized with
 * AssetUnitOfWork/SubscriptionUnitOfWork -- same "keep repositories, CRUD
 * services, and UnitOfWork separate" precedent standing since the
 * Client Due/Vendor Due round (2026-07-23).
 */
export interface OfficeExpenseUnitOfWork {
  runSerializable<T>(fn: (ctx: OfficeExpenseWriteContext) => Promise<T>): Promise<T>;
}
