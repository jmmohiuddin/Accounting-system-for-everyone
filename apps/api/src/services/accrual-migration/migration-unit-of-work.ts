import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaAccountRepository } from '../../repositories/account-repository/account.repository.js';
import { PrismaJournalRepository } from '../../repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalWriteContext } from '../../repositories/journal-unit-of-work/types.js';
import { AccountResolverImpl } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';

/**
 * The accrual backfill's write context and its transaction runner.
 *
 * ── Why this is here and not under src/repositories/ ────────────────────
 *
 * Every other Unit of Work in this codebase is a permanent write shape:
 * issuing an invoice, recording a receipt, closing a period. This one is
 * a ONE-TIME CONVERSION's write shape. It exists to move a book from cash
 * basis to accrual basis exactly once, and when every deployment has been
 * converted it should be deleted along with the rest of
 * `services/accrual-migration/`. Promoting it into the permanent
 * repository layer would leave behind a general-purpose "write a journal
 * entry and re-point a subledger row at it" facility, which is precisely
 * the capability that must NOT be generally available.
 *
 * It still obeys every rule the permanent ones do: SERIALIZABLE isolation
 * (Development Specification §2.2), the `SET CONSTRAINTS ALL IMMEDIATE`
 * discipline that repositories/shared/serializable-write.ts exists to
 * explain (Prisma does not throw on a failed COMMIT — it reports success),
 * and A1: the context it hands out carries the two journal repositories so
 * `JournalPostingService.postWithinTransaction` remains the only thing
 * that inserts a journal row.
 *
 * ── The savepoint, and why --dry-run is honest ──────────────────────────
 *
 * The whole run happens between a SAVEPOINT and its disposition. A dry run
 * does the real work — real inserts, real triggers, real Trigger 6
 * reference numbers — measures the three gates against that real state,
 * and then ROLLBACKs TO SAVEPOINT, writing nothing. A simulation that
 * models what the database WOULD do is a second implementation of the
 * database; this one asks it.
 *
 * A savepoint rather than simply declining to commit, for two reasons:
 * the same code path then serves the test suite (which is already inside
 * its own never-committed transaction, so "don't commit" would mean
 * nothing there), and a gate failure can undo the migration precisely
 * without depending on who owns the outermost transaction.
 */

const SAVEPOINT_NAME = 'nfos_accrual_backfill';

/** A migration is not exempt from the rule that makes the ledger
 * trustworthy (conflict C-12): this interface deliberately offers no way
 * to update or delete a journal row. `linkInvoiceToEntry`/`linkBillToEntry`
 * write `Invoice.journalEntryId`/`Bill.journalEntryId`, which are SUBLEDGER
 * columns — nullable precisely so this backfill could fill them — and
 * nothing else here mutates anything that was already posted. */
export interface AccrualMigrationWriteContext extends JournalWriteContext {
  /** Reads only. Every write in this migration goes through one of the
   * members above or below. */
  tx: Prisma.TransactionClient;
  accountResolver: AccountResolver;
  linkInvoiceToEntry(invoiceId: string, journalEntryId: string): Promise<void>;
  linkBillToEntry(billId: string, journalEntryId: string): Promise<void>;
  /** Forces Triggers 1 and 4 (DEFERRABLE INITIALLY DEFERRED) to judge
   * everything posted so far, so a violation surfaces as a thrown error
   * BEFORE the gates report a verdict rather than at a COMMIT that Prisma
   * would not even throw on. Restores DEFERRED afterward for exactly the
   * reason serializable-write.ts spells out. */
  flushDeferredConstraints(): Promise<void>;
}

export interface MigrationTransactionOptions<T> {
  /** False (the default at every call site) rolls the savepoint back after
   * the gates have run. */
  commit: boolean;
  /**
   * The gates' veto (Document 3 §14.3: "ALL must pass or the whole
   * migration rolls back"). Evaluated on `fn`'s result, so the decision to
   * keep the work is made from the same report the operator reads — a
   * FAIL that printed and committed anyway is not a possible outcome.
   */
  commitIf?: (result: T) => boolean;
  /** Generous by design: this is a whole-book conversion, not a request.
   * Prisma's 5s default would abort a real migration halfway. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;

export async function runAccrualMigrationTransaction<T>(
  db: PrismaClient = defaultPrisma,
  fn: (ctx: AccrualMigrationWriteContext) => Promise<T>,
  options: MigrationTransactionOptions<T>,
): Promise<T> {
  return db.$transaction(
    async (tx) => {
      const accounts = new PrismaAccountRepository(tx);
      const ctx: AccrualMigrationWriteContext = {
        tx,
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        accountResolver: new AccountResolverImpl(accounts),
        async linkInvoiceToEntry(invoiceId, journalEntryId) {
          await tx.invoice.update({ where: { id: invoiceId }, data: { journalEntryId } });
        },
        async linkBillToEntry(billId, journalEntryId) {
          await tx.bill.update({ where: { id: billId }, data: { journalEntryId } });
        },
        async flushDeferredConstraints() {
          await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
          await tx.$executeRawUnsafe('SET CONSTRAINTS ALL DEFERRED');
        },
      };

      await tx.$executeRawUnsafe(`SAVEPOINT ${SAVEPOINT_NAME}`);

      // No try/catch: a throw from `fn` must abort the whole transaction,
      // not be quietly absorbed into a savepoint rollback that then lets a
      // partially-applied migration commit.
      const result = await fn(ctx);

      // Belt and braces — the service already flushes before it grades
      // itself, but nothing here may rely on a caller having remembered to.
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL DEFERRED');

      const keep = options.commit && (options.commitIf?.(result) ?? true);
      if (!keep) {
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${SAVEPOINT_NAME}`);
      }
      await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${SAVEPOINT_NAME}`);

      return result;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxWait: 30_000,
    },
  );
}
