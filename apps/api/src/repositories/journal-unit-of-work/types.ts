import type { JournalRepository } from '../journal-repository/types.js';
import type { JournalLineRepository } from '../journal-line-repository/types.js';

/** Repositories scoped to one open database transaction -- every call made
 * through these two instances during a single `runSerializable` reads and
 * writes inside the same transaction, so composed writes either all commit
 * or all roll back together. */
export interface JournalWriteContext {
  journalRepository: JournalRepository;
  journalLineRepository: JournalLineRepository;
}

/**
 * The only place in the Repository Layer that opens a database
 * transaction. Journal Posting Service is the sole consumer: `post()` and
 * `reverse()` both need to compose more than one write (an entry plus its
 * lines; for `reverse()`, potentially a second entry-plus-lines pair for a
 * linked Profit/Loss Allocation sweep, BR-26) as a single atomic unit.
 *
 * Replaces the pre-extraction pattern of `this.db.$transaction(async (tx)
 * => ...)` with `tx.journalEntry.create(...)` called directly inside the
 * callback -- same transaction boundary, same isolation level, same
 * atomicity guarantee, just handing the callback tx-scoped repositories
 * instead of a raw Prisma transaction client.
 */
export interface JournalUnitOfWork {
  runSerializable<T>(fn: (ctx: JournalWriteContext) => Promise<T>): Promise<T>;
}
