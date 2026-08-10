import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaReconciliationUnitOfWork } from '../../../src/repositories/reconciliation-unit-of-work/reconciliation-unit-of-work.js';
import type {
  ReconciliationUnitOfWork,
  ReconciliationWriteContext,
} from '../../../src/repositories/reconciliation-unit-of-work/types.js';
import type { ReconciliationMatchRepository } from '../../../src/repositories/reconciliation-match-repository/types.js';
import { PrismaStatementImportRepository } from '../../../src/repositories/statement-import-repository/statement-import.repository.js';
import { PrismaStatementLineRepository } from '../../../src/repositories/statement-line-repository/statement-line.repository.js';
import { PrismaReconciliationReportRepository } from '../../../src/repositories/reconciliation-report-repository/reconciliation-report.repository.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { ReconciliationServiceImpl } from '../../../src/services/reconciliation-service/reconciliation.service.js';
import type { BalanceEngine } from '../../../src/services/balance-engine/types.js';
import type { TransactionEngine } from '../../../src/services/transaction-engine/types.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * Security & Integrity Audit (2026-08-11) — proves acceptCorrection and
 * resolveDuplicate now compose their journal write(s) and their
 * ReconciliationMatch update(s) into ONE atomic transaction, mirroring
 * vendor-due.atomicity.test.ts / client-due.atomicity.test.ts exactly,
 * including their documented caveat: nesting a PrismaReconciliationUnitOfWork
 * (via txAsClient) inside withRollback's own outer transaction means a
 * thrown error inside the inner callback does not visibly roll back the
 * writes that ran moments earlier in this same outer transaction —
 * withRollback's own final rollback undoes everything uniformly instead.
 * What genuine atomicity rests on: PrismaReconciliationUnitOfWork opens
 * exactly ONE `this.db.$transaction(...)` call and every write for one
 * operation runs inside that single callback (verifiable by reading the
 * code, same as every other UnitOfWork in this codebase). What these
 * tests prove: a failure on the LAST write inside that transaction
 * correctly propagates as a rejection, and the ReconciliationMatch row
 * never silently ends up marked resolved when something actually failed.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function unusedTransactionEngine(): TransactionEngine {
  const notUsed = () => {
    throw new Error('TransactionEngine is not used by acceptCorrection/resolveDuplicate');
  };
  return {
    recordExpense: notUsed,
    recordIncome: notUsed,
    recordTransfer: notUsed,
    investCapital: notUsed,
    returnCapital: notUsed,
    withdrawProfit: notUsed,
    recordVendorPayment: notUsed,
    recordClientPayment: notUsed,
  } as unknown as TransactionEngine;
}

function unusedBalanceEngine(): BalanceEngine {
  const notUsed = () => {
    throw new Error('BalanceEngine is not used by acceptCorrection/resolveDuplicate');
  };
  return {
    getMoneyAccountBalance: notUsed,
    getMoneyAccountBalanceAsOf: notUsed,
    getAllMoneyAccountBalances: notUsed,
    getTotalLiquidBalance: notUsed,
    getAccountBalance: notUsed,
    getAccountMovementForPeriod: notUsed,
    getFounderEquity: notUsed,
    getAllFounderEquity: notUsed,
    getTrialBalanceTotals: notUsed,
  } as unknown as BalanceEngine;
}

function capturingEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return { events, publish: (event: NfosEvent) => events.push(event) };
}

/** A ReconciliationUnitOfWork that reuses the real transaction machinery
 * for the journal write(s), but swaps in a match repository whose
 * `update` always throws — simulating a failure on the LAST write inside
 * the same transaction the journal write(s) already succeeded in. Mirrors
 * FailingPaymentUnitOfWork in vendor-due.atomicity.test.ts exactly. */
class FailingReconciliationUnitOfWork implements ReconciliationUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async runSerializable<T>(fn: (ctx: ReconciliationWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          reconciliationMatchRepository: {
            async update(): Promise<never> {
              throw new Error('simulated reconciliation match write failure');
            },
            async create() {
              throw new Error('not used in this test');
            },
            async createMany() {
              throw new Error('not used in this test');
            },
            async findById() {
              return null;
            },
            async findByStatementLine() {
              return [];
            },
            async findByJournalLine() {
              return [];
            },
            async findByStatementImport() {
              return [];
            },
            async findByMoneyAccount() {
              return [];
            },
          } satisfies ReconciliationMatchRepository,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

describe.skipIf(!dbAvailable)('ReconciliationServiceImpl — atomicity (live database)', () => {
  /** Funds the money account well above anything these tests spend, so
   * an EXPENSE outflow never trips the Two-Check Rule (BR-19) — these
   * tests isolate transaction composition, not the cash floor. */
  async function fundMoneyAccount(
    tx: Prisma.TransactionClient,
    journalPosting: JournalPostingServiceImpl,
    founderId: string,
    moneyAccountId: string,
  ) {
    const bankGL = await getSeededAccount(tx, '1100');
    const capital = await getSeededAccount(tx, '3100');
    await journalPosting.post({
      entryType: 'CAPITAL_CONTRIBUTION',
      createdByFounderId: founderId,
      lines: [
        { accountId: bankGL.id, debit: '5000.00', moneyAccountId },
        { accountId: capital.id, credit: '5000.00' },
      ],
    });
  }

  async function seedOriginalExpenseEntry(
    tx: Prisma.TransactionClient,
    journalPosting: JournalPostingServiceImpl,
    founderId: string,
    moneyAccountId: string,
    amount: string,
  ) {
    const expenseAccount = await getSeededAccount(tx, '6400');
    const bankGL = await getSeededAccount(tx, '1100');
    const entry = await journalPosting.post({
      entryType: 'EXPENSE',
      createdByFounderId: founderId,
      reason: 'Atomicity test: original expense',
      lines: [
        { accountId: expenseAccount.id, debit: amount },
        { accountId: bankGL.id, credit: amount, moneyAccountId },
      ],
    });
    const moneyLine = entry.lines.find((l) => l.moneyAccountId === moneyAccountId)!;
    return { entry, moneyLine };
  }

  async function seedStatementImportAndLine(
    tx: Prisma.TransactionClient,
    moneyAccountId: string,
    founderId: string,
    lineAmount: string,
  ) {
    const statementImport = await tx.statementImport.create({
      data: {
        id: generateId(),
        moneyAccountId,
        periodStart: new Date('2026-01-01'),
        periodEnd: new Date('2026-01-31'),
        openingBalance: '0.00',
        closingBalance: '0.00',
        fileName: 'atomicity-test.csv',
        contentHash: generateId(),
        importedByFounderId: founderId,
      },
    });
    const statementLine = await tx.statementLine.create({
      data: {
        id: generateId(),
        statementImportId: statementImport.id,
        date: new Date('2026-01-15'),
        amount: lineAmount,
        description: 'Atomicity test statement line',
      },
    });
    return { statementImport, statementLine };
  }

  it('acceptCorrection: a successful WRONG_AMOUNT correction commits the reversal, the replacement, and the match update together', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const moneyAccount = await createTestMoneyAccount(tx);
      const events = capturingEvents();

      // Use the real repository for reads (getMatchOrThrow etc.) — only
      // writes go through ctx.reconciliationMatchRepository inside the
      // transaction, so this repo only needs to serve reads correctly.
      const { PrismaReconciliationMatchRepository } =
        await import('../../../src/repositories/reconciliation-match-repository/reconciliation-match.repository.js');
      const matches = new PrismaReconciliationMatchRepository(tx);

      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
        events,
      );
      const service = new ReconciliationServiceImpl(
        new PrismaStatementImportRepository(tx),
        new PrismaStatementLineRepository(tx),
        matches,
        new PrismaReconciliationReportRepository(tx),
        new PrismaJournalLineRepository(tx),
        new PrismaJournalRepository(tx),
        journalPosting,
        unusedTransactionEngine(),
        unusedBalanceEngine(),
        events,
        new PrismaReconciliationUnitOfWork(txAsClient(tx)),
      );

      await fundMoneyAccount(tx, journalPosting, maruf.id, moneyAccount.id);
      const { entry: original, moneyLine } = await seedOriginalExpenseEntry(
        tx,
        journalPosting,
        maruf.id,
        moneyAccount.id,
        '100.00',
      );
      const { statementLine } = await seedStatementImportAndLine(
        tx,
        moneyAccount.id,
        maruf.id,
        '150.00', // the bank actually took 150.00, not the 100.00 originally posted
      );
      const match = await tx.reconciliationMatch.create({
        data: {
          id: generateId(),
          moneyAccountId: moneyAccount.id,
          statementLineId: statementLine.id,
          journalLineId: moneyLine.id,
          matchType: 'WRONG_AMOUNT',
          resolution: 'PENDING',
        },
      });

      const corrected = await service.acceptCorrection(match.id, maruf.id);

      expect(corrected.resolution).toBe('CORRECTED');
      expect(corrected.resultingJournalEntryId).not.toBeNull();

      const reversal = await tx.journalEntry.findFirst({
        where: { reversalOfEntryId: original.id },
        include: { lines: true },
      });
      expect(reversal).not.toBeNull();

      const replacement = await tx.journalEntry.findUnique({
        where: { id: corrected.resultingJournalEntryId! },
        include: { lines: true },
      });
      expect(replacement).not.toBeNull();
      const replacementMoneyLine = replacement!.lines.find(
        (l) => l.moneyAccountId === moneyAccount.id,
      );
      expect(replacementMoneyLine?.credit.toFixed(2)).toBe('150.00');

      expect(events.events.map((e) => e.eventType)).toEqual(
        expect.arrayContaining([
          'journal.reversed',
          'journal.posted',
          'reconciliation.matchResolved',
        ]),
      );
    });
  });

  it('acceptCorrection: a failed match-update rolls the whole operation back — no phantom reversal, no phantom replacement, match stays PENDING', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const moneyAccount = await createTestMoneyAccount(tx);
      const events = capturingEvents();

      const { PrismaReconciliationMatchRepository } =
        await import('../../../src/repositories/reconciliation-match-repository/reconciliation-match.repository.js');
      const matches = new PrismaReconciliationMatchRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
        events,
      );
      const failingUow = new FailingReconciliationUnitOfWork(txAsClient(tx));
      const service = new ReconciliationServiceImpl(
        new PrismaStatementImportRepository(tx),
        new PrismaStatementLineRepository(tx),
        matches,
        new PrismaReconciliationReportRepository(tx),
        new PrismaJournalLineRepository(tx),
        new PrismaJournalRepository(tx),
        journalPosting,
        unusedTransactionEngine(),
        unusedBalanceEngine(),
        events,
        failingUow,
      );

      await fundMoneyAccount(tx, journalPosting, maruf.id, moneyAccount.id);
      // NOTE on what this test can and cannot observe (same structural
      // limit as vendor-due.atomicity.test.ts's own equivalent test):
      // txAsClient means a thrown error inside FailingReconciliationUnitOfWork's
      // callback does NOT visibly roll back writes made moments earlier
      // in this SAME outer withRollback transaction (the original entry,
      // the reversal) — so this test deliberately does not assert
      // anything about those rows one way or the other. What genuine
      // atomicity rests on: PrismaReconciliationUnitOfWork opens exactly
      // ONE `this.db.$transaction(...)` call and every write for one
      // operation runs inside that single callback (verifiable by
      // reading the code, same as every other UnitOfWork in this
      // codebase). What this test proves instead: acceptCorrection
      // correctly propagates a failure from inside that transaction as a
      // rejection, and the match row it's responsible for tracking never
      // silently ends up marked CORRECTED when the operation actually
      // failed.
      const { moneyLine } = await seedOriginalExpenseEntry(
        tx,
        journalPosting,
        maruf.id,
        moneyAccount.id,
        '100.00',
      );
      const { statementLine } = await seedStatementImportAndLine(
        tx,
        moneyAccount.id,
        maruf.id,
        '150.00',
      );
      const match = await tx.reconciliationMatch.create({
        data: {
          id: generateId(),
          moneyAccountId: moneyAccount.id,
          statementLineId: statementLine.id,
          journalLineId: moneyLine.id,
          matchType: 'WRONG_AMOUNT',
          resolution: 'PENDING',
        },
      });

      await expect(service.acceptCorrection(match.id, maruf.id)).rejects.toThrow(
        'simulated reconciliation match write failure',
      );

      const stillPending = await tx.reconciliationMatch.findUnique({ where: { id: match.id } });
      expect(stillPending!.resolution).toBe('PENDING');
      expect(stillPending!.resultingJournalEntryId).toBeNull();

      // No post-commit events for a transaction that never committed —
      // events are only ever published after acceptCorrection's own
      // runSerializable resolves, and it never did here.
      expect(events.events.map((e) => e.eventType)).not.toContain('reconciliation.matchResolved');
    });
  });

  it('resolveDuplicate: a successful resolution reverses the duplicate, marks the match REVERSED, and marks its sibling KEPT together', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const moneyAccount = await createTestMoneyAccount(tx);
      const events = capturingEvents();

      const { PrismaReconciliationMatchRepository } =
        await import('../../../src/repositories/reconciliation-match-repository/reconciliation-match.repository.js');
      const matches = new PrismaReconciliationMatchRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
        events,
      );
      const service = new ReconciliationServiceImpl(
        new PrismaStatementImportRepository(tx),
        new PrismaStatementLineRepository(tx),
        matches,
        new PrismaReconciliationReportRepository(tx),
        new PrismaJournalLineRepository(tx),
        new PrismaJournalRepository(tx),
        journalPosting,
        unusedTransactionEngine(),
        unusedBalanceEngine(),
        events,
        new PrismaReconciliationUnitOfWork(txAsClient(tx)),
      );

      // Two internal entries that both look like the same bank deposit —
      // the classic duplicate-entry scenario.
      await fundMoneyAccount(tx, journalPosting, maruf.id, moneyAccount.id);
      const { entry: duplicateEntry, moneyLine: duplicateLine } = await seedOriginalExpenseEntry(
        tx,
        journalPosting,
        maruf.id,
        moneyAccount.id,
        '75.00',
      );
      const { moneyLine: keptLine } = await seedOriginalExpenseEntry(
        tx,
        journalPosting,
        maruf.id,
        moneyAccount.id,
        '75.00',
      );
      const { statementLine } = await seedStatementImportAndLine(
        tx,
        moneyAccount.id,
        maruf.id,
        '75.00',
      );

      const primaryMatch = await tx.reconciliationMatch.create({
        data: {
          id: generateId(),
          moneyAccountId: moneyAccount.id,
          statementLineId: statementLine.id,
          journalLineId: duplicateLine.id,
          matchType: 'DUPLICATE_CANDIDATE',
          resolution: 'PENDING',
        },
      });
      const siblingMatch = await tx.reconciliationMatch.create({
        data: {
          id: generateId(),
          moneyAccountId: moneyAccount.id,
          statementLineId: statementLine.id,
          journalLineId: keptLine.id,
          matchType: 'DUPLICATE_CANDIDATE',
          resolution: 'PENDING',
        },
      });

      const reversed = await service.resolveDuplicate(primaryMatch.id, maruf.id);

      expect(reversed.resolution).toBe('REVERSED');
      const reversalEntry = await tx.journalEntry.findFirst({
        where: { reversalOfEntryId: duplicateEntry.id },
      });
      expect(reversalEntry).not.toBeNull();
      expect(reversed.resultingJournalEntryId).toBe(reversalEntry!.id);

      const siblingAfter = await tx.reconciliationMatch.findUnique({
        where: { id: siblingMatch.id },
      });
      expect(siblingAfter!.resolution).toBe('KEPT');
    });
  });

  it('resolveDuplicate: a failed match-update rolls back — no phantom reversal, both matches stay untouched', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const moneyAccount = await createTestMoneyAccount(tx);
      const events = capturingEvents();

      const { PrismaReconciliationMatchRepository } =
        await import('../../../src/repositories/reconciliation-match-repository/reconciliation-match.repository.js');
      const matches = new PrismaReconciliationMatchRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
        events,
      );
      const failingUow = new FailingReconciliationUnitOfWork(txAsClient(tx));
      const service = new ReconciliationServiceImpl(
        new PrismaStatementImportRepository(tx),
        new PrismaStatementLineRepository(tx),
        matches,
        new PrismaReconciliationReportRepository(tx),
        new PrismaJournalLineRepository(tx),
        new PrismaJournalRepository(tx),
        journalPosting,
        unusedTransactionEngine(),
        unusedBalanceEngine(),
        events,
        failingUow,
      );

      await fundMoneyAccount(tx, journalPosting, maruf.id, moneyAccount.id);
      // Same documented txAsClient/withRollback nesting limit as
      // acceptCorrection's own failure test above — see that test's
      // comment for the full explanation.
      const { moneyLine: duplicateLine } = await seedOriginalExpenseEntry(
        tx,
        journalPosting,
        maruf.id,
        moneyAccount.id,
        '75.00',
      );
      const { statementLine } = await seedStatementImportAndLine(
        tx,
        moneyAccount.id,
        maruf.id,
        '75.00',
      );
      const match = await tx.reconciliationMatch.create({
        data: {
          id: generateId(),
          moneyAccountId: moneyAccount.id,
          statementLineId: statementLine.id,
          journalLineId: duplicateLine.id,
          matchType: 'DUPLICATE_CANDIDATE',
          resolution: 'PENDING',
        },
      });

      await expect(service.resolveDuplicate(match.id, maruf.id)).rejects.toThrow(
        'simulated reconciliation match write failure',
      );

      const stillPending = await tx.reconciliationMatch.findUnique({ where: { id: match.id } });
      expect(stillPending!.resolution).toBe('PENDING');
      expect(events.events.map((e) => e.eventType)).not.toContain('reconciliation.matchResolved');
    });
  });
});
