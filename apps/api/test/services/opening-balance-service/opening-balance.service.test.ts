import { describe, expect, it } from 'vitest';
import { captureThrown, expectUserFacingError } from '../../helpers/assert-error-copy.js';
import { Prisma } from '@prisma/client';
import { OpeningBalanceServiceImpl } from '../../../src/services/opening-balance-service/opening-balance.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaFounderRepository } from '../../../src/repositories/founder-repository/founder.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * The opening-balance wizard (FR-06, AC-189).
 *
 * `OPENING_BALANCE` has been a valid entry type since Phase 1A and had
 * NEVER been posted — one of the five unused entry types the audit found.
 * These are the first tests that post one.
 */
function build(tx: Prisma.TransactionClient) {
  const repos = txRepositories(tx);
  const accounts = new PrismaAccountRepository(tx);
  return new OpeningBalanceServiceImpl(
    new JournalPostingServiceImpl(repos.unitOfWork),
    new AccountResolverImpl(accounts),
    new BalanceEngineImpl(
      accounts,
      new PrismaMoneyAccountRepository(tx),
      new PrismaFounderRepository(tx),
      new PrismaJournalLineRepository(tx),
    ),
  );
}

const AS_OF = new Date('2026-06-30');

describe('OpeningBalanceService — preview (pure)', () => {
  const svc = new OpeningBalanceServiceImpl();

  it('reports balanced when debits equal credits, and needs no suspense', () => {
    const p = svc.preview([
      { accountId: 'a', debit: '10000.00' },
      { accountId: 'b', credit: '10000.00' },
    ]);
    expect(p.balances).toBe(true);
    expect(p.difference).toBe('0.00');
    expect(p.suspense).toBeNull();
  });

  it('puts suspense on the CREDIT side when debits exceed credits', () => {
    // Debits are 250 too high, so the entry is short a credit.
    const p = svc.preview([
      { accountId: 'a', debit: '10250.00' },
      { accountId: 'b', credit: '10000.00' },
    ]);
    expect(p.balances).toBe(false);
    expect(p.difference).toBe('250.00');
    expect(p.suspense).toEqual({ side: 'CREDIT', amount: '250.00' });
  });

  it('puts suspense on the DEBIT side when credits exceed debits', () => {
    const p = svc.preview([
      { accountId: 'a', debit: '9000.00' },
      { accountId: 'b', credit: '9400.00' },
    ]);
    expect(p.difference).toBe('-400.00');
    expect(p.suspense).toEqual({ side: 'DEBIT', amount: '400.00' });
  });

  /**
   * Four DISTINCT rules, four distinct assertions.
   *
   * These were previously four bare `.toThrow()` calls in one test, which
   * one generic "invalid input" throw would have satisfied — three of the
   * four rules could have been deleted outright without the suite noticing.
   * That matters more here than almost anywhere else in the product: this is
   * the migration path, the one screen where a business's entire history
   * enters the books, and a rule that silently stops firing lets a wrong
   * opening position in permanently.
   *
   * Each now asserts the `problem` discriminator on `details`, so the rule
   * is identified by contract rather than by its sentence.
   */
  it('rejects an empty list of opening balances', () => {
    expectUserFacingError(
      captureThrown(() => svc.preview([])),
      {
        code: 'VALIDATION_ERROR',
        details: { problem: 'NO_LINES' },
      },
    );
  });

  it('rejects a negative opening balance, naming the line', () => {
    expectUserFacingError(
      captureThrown(() =>
        svc.preview([
          { accountId: 'a', debit: '100.00' },
          { accountId: 'b', debit: '-5.00' },
        ]),
      ),
      {
        code: 'VALIDATION_ERROR',
        details: { problem: 'NEGATIVE_AMOUNT', line: 2 },
        mentions: ['Line 2'],
      },
    );
  });

  it('rejects an opening balance given on both sides at once', () => {
    expectUserFacingError(
      captureThrown(() => svc.preview([{ accountId: 'a', debit: '5.00', credit: '5.00' }])),
      {
        code: 'VALIDATION_ERROR',
        details: { problem: 'BOTH_SIDES', line: 1 },
        mentions: ['Line 1'],
      },
    );
  });

  it('rejects an opening balance of zero rather than silently recording nothing', () => {
    expectUserFacingError(
      captureThrown(() => svc.preview([{ accountId: 'a', debit: '0', credit: '0' }])),
      {
        code: 'VALIDATION_ERROR',
        details: { problem: 'ZERO_AMOUNT', line: 1 },
        mentions: ['Line 1'],
      },
    );
  });
});

describe.runIf(dbAvailable)('OpeningBalanceService — posting (live database)', () => {
  it('posts ONE balanced OPENING_BALANCE entry for a business whose books already balance', async () => {
    await withRollback(async (tx) => {
      const svc = build(tx);
      const f = await getSeededFounders(tx);
      const money = await createTestMoneyAccount(tx, { name: 'Migrating Bank' });
      const bankGl = await getSeededAccount(tx, '1100');
      const capital = await getSeededAccount(tx, '3100');

      // The business arrives holding 50,000 in the bank, all of it owner
      // capital. Hand-computed: debits 50,000 = credits 50,000, no suspense.
      const result = await svc.post({
        asOfDate: AS_OF,
        createdByFounderId: f.all[0]!.id,
        lines: [
          { accountId: bankGl.id, debit: '50000.00', moneyAccountId: money.id },
          { accountId: capital.id, credit: '50000.00' },
        ],
      });

      expect(result.balances).toBe(true);
      expect(result.suspense).toBeNull();
      expect(result.unresolvedTask).toBeNull();

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: result.journalEntryId },
        include: { lines: true },
      });
      expect(entry.entryType).toBe('OPENING_BALANCE');
      expect(entry.lines).toHaveLength(2);

      // The money LOCATION must read 50,000 too, not just the GL account —
      // that is what `moneyAccountId` on the line is for.
      const balances = new BalanceEngineImpl(
        new PrismaAccountRepository(tx),
        new PrismaMoneyAccountRepository(tx),
        new PrismaFounderRepository(tx),
        new PrismaJournalLineRepository(tx),
      );
      expect((await balances.getMoneyAccountBalance(money.id)).toFixed(2)).toBe('50000.00');
    });
  });

  it('routes an unexplained difference to the suspense account and states the task (FR-06)', async () => {
    await withRollback(async (tx) => {
      const svc = build(tx);
      const f = await getSeededFounders(tx);
      const money = await createTestMoneyAccount(tx, { name: 'Migrating Bank 2' });
      const bankGl = await getSeededAccount(tx, '1100');
      const capital = await getSeededAccount(tx, '3100');

      // The business thinks it holds 50,000 but can only account for 48,000
      // of it. Refusing the migration would leave the user with no way in;
      // absorbing the 2,000 into equity would hide it forever.
      const result = await svc.post({
        asOfDate: AS_OF,
        createdByFounderId: f.all[0]!.id,
        lines: [
          { accountId: bankGl.id, debit: '50000.00', moneyAccountId: money.id },
          { accountId: capital.id, credit: '48000.00' },
        ],
      });

      expect(result.balances).toBe(false);
      expect(result.suspense).toEqual({ side: 'CREDIT', amount: '2000.00' });
      expect(result.unresolvedTask).toContain('2000.00');

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: result.journalEntryId },
        include: { lines: true },
      });
      // Three lines now: the two supplied, plus suspense.
      expect(entry.lines).toHaveLength(3);

      // And the entry BALANCES — which is the point. The books are usable
      // from day one and the unexplained amount is visible and labelled.
      const debit = entry.lines.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
      const credit = entry.lines.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
      expect(debit.toFixed(2)).toBe('50000.00');
      expect(credit.toFixed(2)).toBe('50000.00');

      const outstanding = await svc.outstandingSuspense();
      expect(outstanding.toFixed(2)).toBe('2000.00');
    });
  });

  it('dates the entry to the migration date, not to today', async () => {
    await withRollback(async (tx) => {
      const svc = build(tx);
      const f = await getSeededFounders(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const capital = await getSeededAccount(tx, '3100');
      const money = await createTestMoneyAccount(tx, { name: 'Migrating Bank 3' });

      const result = await svc.post({
        asOfDate: AS_OF,
        createdByFounderId: f.all[0]!.id,
        lines: [
          { accountId: bankGl.id, debit: '100.00', moneyAccountId: money.id },
          { accountId: capital.id, credit: '100.00' },
        ],
      });

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: result.journalEntryId },
      });
      // The opening position belongs to the day before the first period the
      // business keeps books here — a report for that period must not pick
      // it up as activity.
      expect(entry.entryDate.toISOString().slice(0, 10)).toBe('2026-06-30');
    });
  });
});
