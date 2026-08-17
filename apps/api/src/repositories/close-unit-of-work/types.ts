import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { AccountRepository } from '../account-repository/types.js';
import type { CloseChecklistRepository } from '../close-checklist-repository/types.js';
import type { CloseRunRepository } from '../close-run-repository/types.js';
import type { FiscalPeriodRepository } from '../fiscal-period-repository/types.js';
import type { FounderRepository } from '../founder-repository/types.js';
import type { AccountResolver } from '../../services/account-resolver/types.js';
import type { BalanceEngine } from '../../services/balance-engine/types.js';

/**
 * Everything a close write needs, all scoped to the SAME open database
 * transaction -- extends JournalWriteContext (not a separate, parallel
 * shape) so the exact same `postWithinTransaction()` /
 * `reverseWithinTransaction()` calls Journal Posting Service already
 * exposes work unmodified here too. Mirrors ReconciliationWriteContext,
 * with one deliberate difference explained below.
 *
 * ── Why a SERVICE (`balanceEngine`, `accountResolver`) is in a write
 *    context, when no other unit of work in this codebase does that ────
 *
 * TR-CLO-01 requires post-close verification to run and, on failure, to
 * roll the closing entries back. That is only possible if the verification
 * reads the closing entries BEFORE they commit — a balance engine bound to
 * the global Prisma client would be reading the pre-close ledger and would
 * report a flawless close every time, including when the close was wrong.
 * Both are therefore built here from the same tx-scoped repositories, and
 * are the SAME production classes every other caller uses (A2: one source
 * for every balance) — not a second, verification-only balance path. The
 * genuinely independent re-derivation lives where it belongs, in
 * src/verification/ledger-verification.ts (INV-09, INV-15), which shares
 * no code with this at all (A4).
 */
export interface CloseWriteContext extends JournalWriteContext {
  accountRepository: AccountRepository;
  founderRepository: FounderRepository;
  fiscalPeriodRepository: FiscalPeriodRepository;
  closeRunRepository: CloseRunRepository;
  closeChecklistRepository: CloseChecklistRepository;
  /** Reads the ledger as it stands INSIDE this transaction — including the
   * closing entries this transaction has just written and not yet
   * committed. See the class comment above. */
  balanceEngine: BalanceEngine;
  /** Same reason: a resolver on the global client cannot see a chart edit
   * made inside this transaction (the precedent is already set by
   * test/helpers/tx-repositories.ts, which builds one for exactly this). */
  accountResolver: AccountResolver;
}

/**
 * A dedicated, narrowly-scoped unit of work for Period Close's composed
 * atomic writes (M15):
 *  - `postClosingEntries`: post the four closing entries, run post-close
 *    verification against the ledger they produced, and record the result
 *    on the close run — all or nothing, because TR-CLO-01's "any failure
 *    rolls back the closing entries" is only true if the verification runs
 *    inside the same transaction as the postings it is judging.
 *  - `lockPeriod` / `reopenPeriod`: the period status change, the close
 *    run's completion, the checklist rows and (for a reopen) the reversal
 *    entries all commit or roll back together — a period left LOCKED with
 *    its closing entries reversed, or reopened with them still standing,
 *    is exactly the divergence this pattern exists to prevent.
 *
 * Deliberately its own file, NOT generalised with JournalUnitOfWork or
 * ReconciliationUnitOfWork -- same "new, narrowly scoped unit of work per
 * genuinely new atomic-write shape" precedent as every other UnitOfWork
 * here (founder decision 2026-07-23, still standing).
 */
export interface CloseUnitOfWork {
  runSerializable<T>(fn: (ctx: CloseWriteContext) => Promise<T>): Promise<T>;
}
