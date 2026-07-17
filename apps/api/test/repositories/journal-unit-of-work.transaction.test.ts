import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, prisma, getSeededFounders } from '../helpers/db-test.js';
import { generateId } from '../../src/lib/id.js';
import { PrismaJournalUnitOfWork } from '../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';

/**
 * Proves the one guarantee the whole Repository Layer extraction must never
 * weaken (Phase 1B "Transactions" rule): JournalUnitOfWork.runSerializable
 * composes writes atomically — if the callback throws after some writes
 * already happened, none of them survive.
 *
 * Deliberately does NOT use withRollback/txAsClient. That harness runs
 * every test inside ONE already-open outer transaction and simulates
 * `.$transaction()` by calling the callback directly against the same
 * `tx` (see tx-as-client.ts) -- it never opens a real nested transaction,
 * so a throw inside it would NOT exercise genuine Postgres rollback
 * semantics; the accidentally-written row would simply remain part of the
 * outer test transaction's uncommitted state until the outer rollback
 * cleans up everything at the very end, regardless of whether the write
 * "should" have survived. Only a real, separate `$transaction` call --
 * using the actual top-level Prisma client, exactly as production code
 * does -- can prove this.
 *
 * Deliberately does NOT also test the successful-commit path this way:
 * journal_entries is immutable (Trigger 5, unconditional — not even a raw
 * DELETE can clean up a row it commits for real), so a real, uncontained
 * transaction that succeeds would permanently pollute the database with
 * no way to remove it afterward. That path doesn't need separate proof
 * here anyway — every one of this project's 200+ withRollback-based
 * tests already exercises runSerializable's successful multi-write
 * composition (post()'s entry+lines, reverse()'s original+linked-
 * allocation pair) end-to-end; txAsClient only diverges from real
 * transaction semantics on the rollback-after-partial-write case this
 * file exists to cover.
 */
const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('PrismaJournalUnitOfWork (live database, real transaction)', () => {
  it('rolls back every composed write when the callback throws partway through', async () => {
    const { maruf } = await getSeededFounders(prisma);
    const unitOfWork = new PrismaJournalUnitOfWork(prisma);
    const entryId = generateId();

    await expect(
      unitOfWork.runSerializable(async (ctx) => {
        // First write succeeds inside the transaction...
        await ctx.journalRepository.create({
          id: entryId,
          entryType: 'REVENUE',
          entryDate: new Date(),
          createdByFounderId: maruf.id,
        });
        // ...then the composition fails before a second write, exactly the
        // shape reverse()'s original+linked-allocation composition risks.
        throw new Error('simulated mid-transaction failure');
      }),
    ).rejects.toThrow('simulated mid-transaction failure');

    // A separate, fresh query against the real database (not the aborted
    // transaction) -- the entry must never have committed. Self-cleaning
    // by construction: if this assertion passes, there is nothing left to
    // clean up.
    const found = await prisma.journalEntry.findUnique({ where: { id: entryId } });
    expect(found).toBeNull();
  });
});
