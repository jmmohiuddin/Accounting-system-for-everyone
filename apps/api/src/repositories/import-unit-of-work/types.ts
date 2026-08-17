import type { AccountRepository } from '../account-repository/types.js';
import type { ClientRepository } from '../client-repository/types.js';
import type { FiscalPeriodRepository } from '../fiscal-period-repository/types.js';
import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { MoneyAccountRepository } from '../money-account-repository/types.js';
import type { VendorRepository } from '../vendor-repository/types.js';

/**
 * Everything a CSV import needs, all scoped to the SAME open database
 * transaction — extending `JournalWriteContext` (never a parallel shape) so
 * the `postWithinTransaction()` Journal Posting Service already exposes
 * works here unmodified, exactly as `AssetWriteContext` does.
 *
 * ── Why an import needs its own unit of work ────────────────────────────
 *
 * PRD §33 states the constraint in five words: an import "must never
 * half-commit". "Either the whole import lands or none of it does. An
 * import that partially succeeds leaves a user unable to tell what state
 * their books are in, which is worse than an import that fails."
 *
 * A file of two hundred transactions is two hundred journal entries. Posted
 * through two hundred separate calls to `journalPostingService.post()`,
 * each opens its own transaction and each commits on its own — so a file
 * that fails at row 150 leaves 149 entries in the ledger and no record
 * anywhere of which 149. That is precisely the outcome the requirement
 * names as worse than failing.
 *
 * One transaction, opened here, is the whole answer.
 *
 * ── Why the READ repositories are in here too ──────────────────────────
 *
 * `accountRepository` and `fiscalPeriodRepository` are needed for writes in
 * some kinds and for VALIDATION in all of them, and the validation has to
 * run inside this same transaction. A locked-period check that read through
 * a different connection would be answering a question about a different
 * snapshot from the one the write lands in — a gap between "may I?" and "I
 * did", which is the shape of every check that turns out not to have
 * checked anything.
 *
 * ── What is deliberately NOT here ──────────────────────────────────────
 *
 * `session_replication_role`, in any form. Every trigger fires on every row
 * this unit of work writes, Trigger 10 (the fiscal period lock) most of
 * all. The importer reads the period grid so it can REFUSE a row by name
 * and with the period's status, before the trigger has to; the trigger
 * remains the authority, and a row that somehow got past the read check
 * still cannot be written. Those are two independent defences, and the
 * importer is allowed to weaken neither.
 */
export interface ImportWriteContext extends JournalWriteContext {
  accountRepository: AccountRepository;
  clientRepository: ClientRepository;
  vendorRepository: VendorRepository;
  moneyAccountRepository: MoneyAccountRepository;
  fiscalPeriodRepository: FiscalPeriodRepository;
}

/**
 * One open transaction per import file. Kept its own file rather than
 * generalised with the other units of work, matching the standing founder
 * decision (2026-07-23) to keep repositories, CRUD services and units of
 * work separate.
 */
export interface ImportUnitOfWork {
  runSerializable<T>(fn: (ctx: ImportWriteContext) => Promise<T>): Promise<T>;
}
