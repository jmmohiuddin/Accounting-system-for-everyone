import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { ReconciliationMatchRepository } from '../reconciliation-match-repository/types.js';

/** Everything Reconciliation Service's composed writes need, all scoped
 * to the SAME open database transaction -- extends JournalWriteContext
 * (not a separate, parallel shape) so the exact same
 * postWithinTransaction()/reverseWithinTransaction() calls Journal
 * Posting Service already exposes for its own composed writes work
 * unmodified here too. Mirrors ReceiptWriteContext exactly. */
export interface ReconciliationWriteContext extends JournalWriteContext {
  reconciliationMatchRepository: ReconciliationMatchRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for Reconciliation Service's
 * two composed atomic writes (Security & Integrity Audit, 2026-08-11):
 * `acceptCorrection` (reverse the original entry, post the corrected
 * replacement, update the match to CORRECTED) and `resolveDuplicate`
 * (reverse the duplicate entry, update the match to REVERSED, and update
 * any sibling duplicate-candidate match to KEPT) each need their journal
 * write(s) and their ReconciliationMatch update(s) to commit or roll back
 * together -- before this, each was a separate top-level call, so a
 * crash mid-sequence could leave the ledger correctly reversed/reposted
 * while the match row stayed stuck PENDING, or vice versa. Deliberately
 * its own file, not folded into JournalUnitOfWork or ReceiptUnitOfWork --
 * same "new, narrowly scoped unit of work per genuinely new atomic-write
 * shape" precedent as every other UnitOfWork in this codebase.
 */
export interface ReconciliationUnitOfWork {
  runSerializable<T>(fn: (ctx: ReconciliationWriteContext) => Promise<T>): Promise<T>;
}
