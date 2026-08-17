import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { ReconciliationMatch, StatementImport, StatementLine } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { ConflictError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { ReconciliationServiceImpl } from '../../../src/services/reconciliation-service/reconciliation.service.js';
import type { JournalRepository } from '../../../src/repositories/journal-repository/types.js';
import type { JournalLineRepository } from '../../../src/repositories/journal-line-repository/types.js';
import type { ReconciliationMatchRepository } from '../../../src/repositories/reconciliation-match-repository/types.js';
import type { ReconciliationReportRepository } from '../../../src/repositories/reconciliation-report-repository/types.js';
import type { StatementImportRepository } from '../../../src/repositories/statement-import-repository/types.js';
import type { StatementLineRepository } from '../../../src/repositories/statement-line-repository/types.js';
import type { BalanceEngine } from '../../../src/services/balance-engine/types.js';
import type { JournalPostingService } from '../../../src/services/journal-posting/types.js';
import type { TransactionEngine } from '../../../src/services/transaction-engine/types.js';

/**
 * Service-level orchestration rules NOT already covered by
 * matching-engine.test.ts (pure matching) or correction.test.ts (pure
 * correction math): idempotency, resolution-state guards, the
 * balance-mismatch hard stop, and reopen. Every ledger-writing dependency
 * (JournalPostingService, TransactionEngine) is a hand-written fake here
 * — this suite proves the SERVICE calls them correctly, never that the
 * ledger itself is correct (that's Journal Posting Service's own,
 * already-extensive test suite).
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

class FakeStatementImportRepo implements StatementImportRepository {
  rows = new Map<string, StatementImport>();
  async create(data: Parameters<StatementImportRepository['create']>[0]) {
    const row = {
      ...data,
      openingBalance: d(String(data.openingBalance)),
      closingBalance: d(String(data.closingBalance)),
      status: 'IN_PROGRESS' as const,
      completedAt: null,
      createdAt: new Date(),
    } as StatementImport;
    this.rows.set(row.id, row);
    return row;
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findByContentHash(moneyAccountId: string, contentHash: string) {
    return (
      [...this.rows.values()].find(
        (r) => r.moneyAccountId === moneyAccountId && r.contentHash === contentHash,
      ) ?? null
    );
  }
  async findByMoneyAccount(moneyAccountId: string) {
    return [...this.rows.values()].filter((r) => r.moneyAccountId === moneyAccountId);
  }
  async markCompleted(id: string, completedAt: Date) {
    const row = this.rows.get(id)!;
    const updated = { ...row, status: 'COMPLETED' as const, completedAt };
    this.rows.set(id, updated);
    return updated;
  }
  async reopen(id: string) {
    const row = this.rows.get(id)!;
    const updated = { ...row, status: 'IN_PROGRESS' as const, completedAt: null };
    this.rows.set(id, updated);
    return updated;
  }
}

class FakeStatementLineRepo implements StatementLineRepository {
  rows = new Map<string, StatementLine>();
  async createMany(lines: Parameters<StatementLineRepository['createMany']>[0]) {
    for (const line of lines) {
      this.rows.set(line.id, {
        ...line,
        amount: d(String(line.amount)),
        createdAt: new Date(),
      } as StatementLine);
    }
    return lines.length;
  }
  async findByImport(statementImportId: string) {
    return [...this.rows.values()].filter((l) => l.statementImportId === statementImportId);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
}

class FakeReconciliationMatchRepo implements ReconciliationMatchRepository {
  rows = new Map<string, ReconciliationMatch>();
  constructor(private readonly statementLines: FakeStatementLineRepo) {}
  async create(data: Parameters<ReconciliationMatchRepository['create']>[0]) {
    const row = {
      ...data,
      statementLineId: data.statementLineId ?? null,
      journalLineId: data.journalLineId ?? null,
      resolution: data.resolution ?? 'PENDING',
      resultingJournalEntryId: null,
      notes: null,
      resolvedByFounderId: null,
      resolvedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as ReconciliationMatch;
    this.rows.set(row.id, row);
    return row;
  }
  async createMany(data: Parameters<ReconciliationMatchRepository['createMany']>[0]) {
    for (const row of data) await this.create(row);
    return data.length;
  }
  async update(id: string, data: Parameters<ReconciliationMatchRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const updated = { ...row, ...data, updatedAt: new Date() };
    this.rows.set(id, updated);
    return updated;
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findByStatementLine(statementLineId: string) {
    return [...this.rows.values()].filter((m) => m.statementLineId === statementLineId);
  }
  async findByJournalLine(journalLineId: string) {
    return [...this.rows.values()].filter((m) => m.journalLineId === journalLineId);
  }
  async findByStatementImport(statementImportId: string) {
    const lineIds = new Set(
      [...this.statementLines.rows.values()]
        .filter((l) => l.statementImportId === statementImportId)
        .map((l) => l.id),
    );
    return [...this.rows.values()].filter(
      (m) => m.statementLineId && lineIds.has(m.statementLineId),
    );
  }
  async findByMoneyAccount(moneyAccountId: string) {
    return [...this.rows.values()].filter((m) => m.moneyAccountId === moneyAccountId);
  }
}

class FakeReconciliationReportRepo implements ReconciliationReportRepository {
  rows: Array<Awaited<ReturnType<ReconciliationReportRepository['create']>>> = [];
  async create(data: Parameters<ReconciliationReportRepository['create']>[0]) {
    const row = {
      ...data,
      openingBalance: d(String(data.openingBalance)),
      closingBalance: d(String(data.closingBalance)),
      confirmedTotal: d(String(data.confirmedTotal)),
      outstandingTotal: d(String(data.outstandingTotal)),
      adjustedBookBalance: d(String(data.adjustedBookBalance)),
      difference: d(String(data.difference)),
      createdAt: new Date(),
    } as Awaited<ReturnType<ReconciliationReportRepository['create']>>;
    this.rows.push(row);
    return row;
  }
  async findLatestByImport(statementImportId: string) {
    const matches = this.rows.filter((r) => r.statementImportId === statementImportId);
    return matches.at(-1) ?? null;
  }
  async findById(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
}

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

describe('ReconciliationServiceImpl', () => {
  let statementImports: FakeStatementImportRepo;
  let statementLines: FakeStatementLineRepo;
  let matches: FakeReconciliationMatchRepo;
  let reports: FakeReconciliationReportRepo;
  let journalLines: JournalLineRepository;
  let journal: JournalRepository;
  let journalPosting: JournalPostingService;
  let transactions: TransactionEngine;
  let balances: BalanceEngine;
  let events: EventPublisher & { events: NfosEvent[] };
  let service: ReconciliationServiceImpl;

  const MONEY_ACCOUNT_ID = 'money-1';
  const FOUNDER_ID = 'founder-1';

  beforeEach(() => {
    statementImports = new FakeStatementImportRepo();
    statementLines = new FakeStatementLineRepo();
    matches = new FakeReconciliationMatchRepo(statementLines);
    reports = new FakeReconciliationReportRepo();
    journalLines = {
      create: vi.fn(),
      aggregateDebitCredit: vi.fn(),
      findManyWithEntryDate: vi.fn().mockResolvedValue([]),
    };
    journal = {
      create: vi.fn(),
      findById: vi.fn(),
      findByReferenceNumber: vi.fn(),
      findFirstBySourceEntryId: vi.fn(),
      // Added with the Period Close engine's provenance lookup (TR-CLO-02);
      // Reconciliation Service never calls it.
      findManyBySource: vi.fn().mockResolvedValue([]),
      findMany: vi.fn(),
    };
    journalPosting = {
      post: vi.fn(),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(),
      reverseWithinTransaction: vi.fn(),
    };
    transactions = {
      recordExpense: vi.fn(),
      recordIncome: vi.fn(),
      recordTransfer: vi.fn(),
      investCapital: vi.fn(),
      returnCapital: vi.fn(),
      withdrawProfit: vi.fn(),
      recordVendorPayment: vi.fn(),
      recordClientPayment: vi.fn(),
    };
    balances = {
      getMoneyAccountBalance: vi.fn(),
      getMoneyAccountBalanceAsOf: vi.fn().mockResolvedValue(d('0')),
      getAllMoneyAccountBalances: vi.fn(),
      getTotalLiquidBalance: vi.fn(),
      getAccountBalance: vi.fn(),
      getAccountMovementForPeriod: vi.fn(),
      getFounderEquity: vi.fn(),
      getAllFounderEquity: vi.fn(),
      getTrialBalanceTotals: vi.fn(),
    };
    events = fakeEvents();

    service = new ReconciliationServiceImpl(
      statementImports,
      statementLines,
      matches,
      reports,
      journalLines,
      journal,
      journalPosting,
      transactions,
      balances,
      events,
    );
  });

  describe('importStatement — idempotency safeguard', () => {
    it('rejects re-importing the exact same file content for the same Money Account', async () => {
      const input = {
        moneyAccountId: MONEY_ACCOUNT_ID,
        periodStart: new Date('2026-07-01'),
        periodEnd: new Date('2026-07-31'),
        openingBalance: '0.00',
        closingBalance: '500.00',
        fileName: 'july.csv',
        csvContent: 'Date,Amount,Description\n2026-07-05,500.00,Client payment',
        columnMapping: {
          dateColumn: 'Date',
          amountColumn: 'Amount',
          descriptionColumn: 'Description',
        },
        importedByFounderId: FOUNDER_ID,
      };

      await service.importStatement(input);
      await expect(service.importStatement(input)).rejects.toBeInstanceOf(ConflictError);
    });
  });

  describe('resolution-state guards', () => {
    async function createMatch(overrides: Partial<ReconciliationMatch> = {}) {
      return matches.create({
        id: generateId(),
        moneyAccountId: MONEY_ACCOUNT_ID,
        statementLineId: null,
        journalLineId: null,
        matchType: 'AMBIGUOUS',
        resolution: 'PENDING',
        ...overrides,
      } as never);
    }

    it('rejects acting twice on the same match (already resolved)', async () => {
      const match = await createMatch({ resolution: 'CONFIRMED' });
      await expect(service.confirmAmbiguousMatch(match.id, FOUNDER_ID)).rejects.toBeInstanceOf(
        ConflictError,
      );
    });

    it('rejects using the wrong action for a match type (e.g. confirm on a WRONG_AMOUNT row)', async () => {
      const match = await createMatch({ matchType: 'WRONG_AMOUNT' });
      await expect(service.confirmAmbiguousMatch(match.id, FOUNDER_ID)).rejects.toBeInstanceOf(
        ValidationError,
      );
    });
  });

  describe('completeReconciliation', () => {
    async function seedImportWithOneConfirmedMatch(closingBalance: string) {
      const statementImport = await statementImports.create({
        id: 'import-1',
        moneyAccountId: MONEY_ACCOUNT_ID,
        periodStart: new Date('2026-07-01'),
        periodEnd: new Date('2026-07-31'),
        openingBalance: '0.00',
        closingBalance,
        fileName: 'july.csv',
        contentHash: 'hash-1',
        importedByFounderId: FOUNDER_ID,
      });
      await statementLines.createMany([
        {
          id: 'sline-1',
          statementImportId: statementImport.id,
          date: new Date('2026-07-05'),
          amount: '500.00',
          description: 'Client payment',
          externalReference: null,
        },
      ]);
      await matches.create({
        id: 'match-1',
        moneyAccountId: MONEY_ACCOUNT_ID,
        statementLineId: 'sline-1',
        journalLineId: 'jline-1',
        matchType: 'MATCHED',
        resolution: 'CONFIRMED',
      } as never);
      return statementImport;
    }

    it('hard-stops if any item is still PENDING', async () => {
      const statementImport = await seedImportWithOneConfirmedMatch('500.00');
      await matches.create({
        id: 'match-2',
        moneyAccountId: MONEY_ACCOUNT_ID,
        statementLineId: 'sline-2',
        journalLineId: null,
        matchType: 'UNKNOWN',
        resolution: 'PENDING',
      } as never);

      await expect(
        service.completeReconciliation(statementImport.id, FOUNDER_ID),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('hard-stops on any nonzero balance mismatch (§12.2) — never completes with an unexplained difference', async () => {
      const statementImport = await seedImportWithOneConfirmedMatch('999.00'); // does not match book balance (0) + outstanding (0)
      vi.mocked(balances.getMoneyAccountBalanceAsOf).mockResolvedValue(d('0'));

      await expect(
        service.completeReconciliation(statementImport.id, FOUNDER_ID),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('completes and generates a report when everything resolves and the balance matches exactly', async () => {
      const statementImport = await seedImportWithOneConfirmedMatch('0.00');
      vi.mocked(balances.getMoneyAccountBalanceAsOf).mockResolvedValue(d('0'));
      vi.mocked(journalLines.findManyWithEntryDate).mockResolvedValue([]);

      const report = await service.completeReconciliation(statementImport.id, FOUNDER_ID);

      expect(report.difference.toFixed(2)).toBe('0.00');
      expect(report.confirmedTotal.toFixed(2)).toBe('500.00');
      const updated = await statementImports.findById(statementImport.id);
      expect(updated?.status).toBe('COMPLETED');
      expect(events.events.some((e) => e.eventType === 'reconciliation.completed')).toBe(true);
    });
  });

  describe('reopenReconciliation', () => {
    it('rejects reopening an import that is not COMPLETED', async () => {
      const statementImport = await statementImports.create({
        id: 'import-2',
        moneyAccountId: MONEY_ACCOUNT_ID,
        periodStart: new Date('2026-07-01'),
        periodEnd: new Date('2026-07-31'),
        openingBalance: '0.00',
        closingBalance: '0.00',
        fileName: 'july.csv',
        contentHash: 'hash-2',
        importedByFounderId: FOUNDER_ID,
      });
      await expect(
        service.reopenReconciliation(statementImport.id, FOUNDER_ID),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('reopens a COMPLETED import and writes an audit event (founder decision 2026-07-21)', async () => {
      const statementImport = await seedCompletedImport();
      const reopened = await service.reopenReconciliation(statementImport.id, FOUNDER_ID);

      expect(reopened.status).toBe('IN_PROGRESS');
      expect(reopened.completedAt).toBeNull();
      expect(events.events).toContainEqual(
        expect.objectContaining({
          eventType: 'reconciliation.reopened',
          payload: expect.objectContaining({ statementImportId: statementImport.id }),
        }),
      );
    });

    async function seedCompletedImport() {
      const statementImport = await statementImports.create({
        id: 'import-3',
        moneyAccountId: MONEY_ACCOUNT_ID,
        periodStart: new Date('2026-07-01'),
        periodEnd: new Date('2026-07-31'),
        openingBalance: '0.00',
        closingBalance: '0.00',
        fileName: 'july.csv',
        contentHash: 'hash-3',
        importedByFounderId: FOUNDER_ID,
      });
      await statementImports.markCompleted(statementImport.id, new Date());
      return statementImports.findById(statementImport.id) as Promise<StatementImport>;
    }
  });
});
