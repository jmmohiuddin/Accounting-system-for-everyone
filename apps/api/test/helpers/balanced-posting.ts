import { Prisma } from '@prisma/client';
import type { JournalLineInput } from '../../src/services/journal-posting/types.js';
import type {
  DebitCreditTotals,
  JournalLineCreateData,
  JournalLineRepository,
  JournalLineWithEntryDate,
} from '../../src/repositories/journal-line-repository/types.js';

/**
 * R-06 support for the asset-register and client-due service suites.
 *
 * ── Why this file is new rather than an edit to an existing helper ──────
 *
 * Every service suite in this repo hand-rolls its own `postWithinTransaction`
 * fake, and not one of them checks that the lines it was handed BALANCE. So
 * at the service layer an unbalanced entry is invisible: the real
 * `JournalPostingService` (and Trigger 1 behind it) would reject it, but the
 * fake happily records it and the test passes. A posting rule that debits
 * 100 and credits 90 looks fine in every one of those suites.
 *
 * This closes that hole for the two directories this change owns, WITHOUT
 * editing anything those suites already share — nothing here is imported by
 * any other suite, so no other agent's tests can be broken by it. The same
 * treatment is worth applying to the rest, but that is not this change's
 * scope.
 */

/**
 * A posted line reduced to exactly what R-06 cares about: which account,
 * which SIDE, and how much.
 *
 * Amounts become fixed-2dp STRINGS deliberately. `Prisma.Decimal` is an
 * object, and `toEqual` on two Decimals compares internal representation —
 * so an assertion could pass or fail for reasons that have nothing to do
 * with the number being right. Comparing '10000.00' to '10000.00' cannot.
 *
 * The absent side is `null` rather than missing, so a line that credits when
 * it should debit can never match an expectation by having the wrong key
 * simply be absent from both.
 */
export function lineShape(lines: JournalLineInput[]): {
  accountId: string;
  debit: string | null;
  credit: string | null;
  moneyAccountId: string | null;
}[] {
  return lines.map((line) => ({
    accountId: line.accountId,
    debit: line.debit === undefined ? null : new Prisma.Decimal(line.debit).toFixed(2),
    credit: line.credit === undefined ? null : new Prisma.Decimal(line.credit).toFixed(2),
    moneyAccountId: line.moneyAccountId ?? null,
  }));
}

/**
 * The invariant no fake in this repo was checking: total debits equal total
 * credits, to the cent.
 *
 * Call this from inside a `postWithinTransaction` fake, so EVERY entry a
 * suite posts is checked rather than only the ones a test remembered to
 * look at. Also rejects an empty entry — a rule that posts no lines at all
 * would otherwise "balance" at 0 = 0 and slip through.
 */
export function assertBalanced(lines: JournalLineInput[]): void {
  if (lines.length === 0) {
    throw new Error('Unbalanced posting: an entry was posted with no lines at all.');
  }
  const zero = new Prisma.Decimal(0);
  const debit = lines.reduce(
    (sum, line) => sum.plus(line.debit === undefined ? zero : new Prisma.Decimal(line.debit)),
    zero,
  );
  const credit = lines.reduce(
    (sum, line) => sum.plus(line.credit === undefined ? zero : new Prisma.Decimal(line.credit)),
    zero,
  );
  if (!debit.equals(credit)) {
    throw new Error(
      `Unbalanced posting: debits ${debit.toFixed(2)} != credits ${credit.toFixed(2)}.\n` +
        JSON.stringify(lineShape(lines), null, 2),
    );
  }
}

/**
 * A `JournalLineRepository` whose only real behaviour is
 * `aggregateDebitCredit`, driven by amounts a test plants per
 * `journalEntry.sourceId`.
 *
 * It exists so the asset suites can put a NON-ZERO accumulated depreciation
 * into the ledger without a database — which is the only way to prove the
 * disposal rule is right, since nothing in this codebase posts depreciation
 * yet and the figure is therefore always zero in real life.
 *
 * Every `where` it is handed is recorded on `queries`, so a test can also
 * assert that the production code asked for the RIGHT account and the RIGHT
 * asset — not merely that it got a number back.
 */
export class FakeJournalLineRepository implements JournalLineRepository {
  readonly queries: Prisma.JournalLineWhereInput[] = [];

  /** `${accountId}:${sourceId}` -> credit balance planted there. */
  private readonly credits = new Map<string, Prisma.Decimal>();

  /** Plant a credit balance on one account, attributable to one source row. */
  plantCredit(accountId: string, sourceId: string, amount: string): void {
    this.credits.set(`${accountId}:${sourceId}`, new Prisma.Decimal(amount));
  }

  async create(_data: JournalLineCreateData): Promise<never> {
    throw new Error('FakeJournalLineRepository.create is not part of any read path under test');
  }

  async aggregateDebitCredit(where: Prisma.JournalLineWhereInput): Promise<DebitCreditTotals> {
    this.queries.push(where);
    const entry = where.journalEntry as { sourceId?: string } | undefined;
    const key = `${String(where.accountId)}:${String(entry?.sourceId)}`;
    return {
      debit: new Prisma.Decimal(0),
      credit: this.credits.get(key) ?? new Prisma.Decimal(0),
    };
  }

  async findManyWithEntryDate(): Promise<JournalLineWithEntryDate[]> {
    throw new Error(
      'FakeJournalLineRepository.findManyWithEntryDate is not part of any read path under test',
    );
  }
}
