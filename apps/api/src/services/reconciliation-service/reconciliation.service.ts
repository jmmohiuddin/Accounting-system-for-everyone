import { createHash } from 'node:crypto';
import {
  Prisma,
  type ReconciliationMatch,
  type ReconciliationReport,
  type StatementImport,
} from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { parseStatementCsv } from '../../lib/statement-parser.js';
import { ConflictError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { journalRepository } from '../../repositories/journal-repository/journal.repository.js';
import type { JournalRepository } from '../../repositories/journal-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { reconciliationMatchRepository } from '../../repositories/reconciliation-match-repository/reconciliation-match.repository.js';
import type { ReconciliationMatchRepository } from '../../repositories/reconciliation-match-repository/types.js';
import { reconciliationReportRepository } from '../../repositories/reconciliation-report-repository/reconciliation-report.repository.js';
import type { ReconciliationReportRepository } from '../../repositories/reconciliation-report-repository/types.js';
import { statementImportRepository } from '../../repositories/statement-import-repository/statement-import.repository.js';
import type { StatementImportRepository } from '../../repositories/statement-import-repository/types.js';
import { statementLineRepository } from '../../repositories/statement-line-repository/statement-line.repository.js';
import type { StatementLineRepository } from '../../repositories/statement-line-repository/types.js';
import { reconciliationUnitOfWork } from '../../repositories/reconciliation-unit-of-work/reconciliation-unit-of-work.js';
import { formatTaka } from '../shared/error-copy.js';
import type { ReconciliationUnitOfWork } from '../../repositories/reconciliation-unit-of-work/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type {
  JournalEntryWithLines,
  JournalPostingService,
  ReversalResult,
} from '../journal-posting/types.js';
import { transactionEngine } from '../transaction-engine/transaction-engine.service.js';
import type { TransactionEngine } from '../transaction-engine/types.js';
import { buildCorrectedLines, copyLinesUnchanged } from './correction.js';
import {
  runMatchingPass,
  type MatchCandidateJournalLine,
  type MatchCandidateStatementLine,
} from './matching-engine.js';
import type {
  ImportStatementInput,
  ImportStatementResult,
  ReconciliationService,
  ReconciliationWorkspace,
  UnknownClassification,
} from './types.js';
import { policyService } from '../policy-service/policy.service.js';
import type { PolicyService } from '../policy-service/types.js';

const RESOLVED_STATES = ['CONFIRMED', 'CORRECTED', 'REVERSED', 'CLASSIFIED', 'KEPT'] as const;

export class ReconciliationServiceImpl implements ReconciliationService {
  constructor(
    private readonly statementImports: StatementImportRepository = statementImportRepository,
    private readonly statementLines: StatementLineRepository = statementLineRepository,
    private readonly matches: ReconciliationMatchRepository = reconciliationMatchRepository,
    private readonly reports: ReconciliationReportRepository = reconciliationReportRepository,
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    private readonly journal: JournalRepository = journalRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly transactions: TransactionEngine = transactionEngine,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly events: EventPublisher = eventBus,
    private readonly reconciliationUow: ReconciliationUnitOfWork = reconciliationUnitOfWork,
    /** FR-04 — the founder's own matching tolerance. Injected rather than
     * read from a module-level constant, so a test can state the tolerance
     * it is testing without writing to the database. */
    private readonly policies: PolicyService = policyService,
  ) {}

  async importStatement(input: ImportStatementInput): Promise<ImportStatementResult> {
    const contentHash = createHash('sha256').update(input.csvContent, 'utf8').digest('hex');

    // Idempotency safeguard (founder decision 2026-07-21: an
    // implementation safety measure, not a business rule) — reject
    // before any statement line is created.
    const existing = await this.statementImports.findByContentHash(
      input.moneyAccountId,
      contentHash,
    );
    if (existing) {
      throw new ConflictError(
        `This exact file was already imported for this Money Account on ${existing.createdAt.toISOString().slice(0, 10)} (statement import ${existing.id})`,
      );
    }

    const parsedLines = parseStatementCsv(input.csvContent, input.columnMapping);
    if (parsedLines.length === 0) {
      throw new ValidationError('The statement contains no rows to import');
    }

    const statementImport = await this.statementImports.create({
      id: generateId(),
      moneyAccountId: input.moneyAccountId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      openingBalance: input.openingBalance,
      closingBalance: input.closingBalance,
      fileName: input.fileName,
      contentHash,
      importedByFounderId: input.importedByFounderId,
    });

    await this.statementLines.createMany(
      parsedLines.map((line) => ({
        id: generateId(),
        statementImportId: statementImport.id,
        date: line.date,
        amount: line.amount,
        description: line.description,
        externalReference: line.externalReference,
      })),
    );
    const createdLines = await this.statementLines.findByImport(statementImport.id);

    const candidateJournalLines = await this.fetchCandidateJournalLines(
      input.moneyAccountId,
      input.periodEnd,
    );

    // FR-04: the founder's setting, not a constant in the engine. Read
    // once per import rather than per line — the tolerance cannot change
    // half way through a statement, and a per-line read would make one
    // import's results depend on when each row happened to be classified.
    const dateToleranceDays = await this.policies.getReconciliationDateToleranceDays();

    const decisions = runMatchingPass(
      createdLines.map((line): MatchCandidateStatementLine => ({
        id: line.id,
        date: line.date,
        amount: line.amount,
      })),
      candidateJournalLines,
      dateToleranceDays,
    );

    const counts = {
      matched: 0,
      ambiguous: 0,
      duplicateCandidate: 0,
      statementAnomaly: 0,
      wrongAmount: 0,
      wrongDate: 0,
      unknown: 0,
      outstanding: 0,
    };

    const rows = decisions.map((decision) => {
      switch (decision.type) {
        case 'MATCHED':
          counts.matched++;
          return {
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: decision.statementLineId,
            journalLineId: decision.journalLineId,
            matchType: 'MATCHED' as const,
            resolution: 'CONFIRMED' as const,
          };
        case 'AMBIGUOUS':
          counts.ambiguous += decision.candidateJournalLineIds.length;
          return decision.candidateJournalLineIds.map((journalLineId) => ({
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: decision.statementLineId,
            journalLineId,
            matchType: 'AMBIGUOUS' as const,
            resolution: 'PENDING' as const,
          }));
        case 'DUPLICATE_CANDIDATE':
          counts.duplicateCandidate++;
          return decision.candidateJournalLineIds.map((journalLineId) => ({
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: decision.statementLineId,
            journalLineId,
            matchType: 'DUPLICATE_CANDIDATE' as const,
            resolution: 'PENDING' as const,
          }));
        case 'STATEMENT_ANOMALY':
          counts.statementAnomaly += decision.candidateStatementLineIds.length;
          return decision.candidateStatementLineIds.map((statementLineId) => ({
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId,
            journalLineId: decision.journalLineId,
            matchType: 'STATEMENT_ANOMALY' as const,
            resolution: 'PENDING' as const,
          }));
        case 'WRONG_AMOUNT':
          counts.wrongAmount++;
          return {
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: decision.statementLineId,
            journalLineId: decision.journalLineId,
            matchType: 'WRONG_AMOUNT' as const,
            resolution: 'PENDING' as const,
          };
        case 'WRONG_DATE':
          counts.wrongDate++;
          return {
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: decision.statementLineId,
            journalLineId: decision.journalLineId,
            matchType: 'WRONG_DATE' as const,
            resolution: 'PENDING' as const,
          };
        case 'UNKNOWN':
          counts.unknown++;
          return {
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: decision.statementLineId,
            journalLineId: null,
            matchType: 'UNKNOWN' as const,
            resolution: 'PENDING' as const,
          };
        case 'OUTSTANDING':
          counts.outstanding++;
          return {
            id: generateId(),
            moneyAccountId: input.moneyAccountId,
            statementLineId: null,
            journalLineId: decision.journalLineId,
            matchType: 'OUTSTANDING' as const,
            resolution: 'CARRIED_FORWARD' as const,
          };
      }
    });

    await this.matches.createMany(rows.flat());

    this.events.publish(
      createEvent('reconciliation.imported', {
        statementImportId: statementImport.id,
        moneyAccountId: input.moneyAccountId,
        lineCount: createdLines.length,
        importedByFounderId: input.importedByFounderId,
      }),
    );

    return { statementImport, lineCount: createdLines.length, ...counts };
  }

  private async fetchCandidateJournalLines(
    moneyAccountId: string,
    periodEnd: Date,
  ): Promise<MatchCandidateJournalLine[]> {
    const excludedEntryIds = await this.resolvedJournalEntryIds(moneyAccountId);
    const lines = await this.journalLines.findManyWithEntryDate({
      moneyAccountId,
      journalEntry: { entryDate: { lte: periodEnd } },
      reconciliationMatches: { none: { resolution: { in: [...RESOLVED_STATES] } } },
      ...(excludedEntryIds.size > 0 ? { journalEntryId: { notIn: [...excludedEntryIds] } } : {}),
    });
    return lines.map((line) => ({
      id: line.id,
      date: line.journalEntry.entryDate,
      amount: line.debit.minus(line.credit),
    }));
  }

  /** Every journal entry already accounted for by a resolved
   * reconciliation match on this Money Account — directly (the line a
   * match's journalLineId points at), as the entry a
   * correction/classification produced (resultingJournalEntryId), or as
   * the REVERSAL half of either of those. Without this, a
   * accept-correction/resolve-duplicate reversal's own brand-new journal
   * line has no ReconciliationMatch row referencing it at all, so it
   * silently reappears as "outstanding" and corrupts
   * completeReconciliation's balance check (Architecture §12.2) — the
   * undo half of a correction must never look like unreconciled
   * activity. */
  private async resolvedJournalEntryIds(moneyAccountId: string): Promise<Set<string>> {
    const matches = await this.matches.findByMoneyAccount(moneyAccountId);
    const resolved = matches.filter((m) =>
      (RESOLVED_STATES as readonly string[]).includes(m.resolution),
    );

    const entryIds = new Set<string>();
    const journalLineIds = resolved
      .map((m) => m.journalLineId)
      .filter((id): id is string => id !== null);
    if (journalLineIds.length > 0) {
      const lines = await this.journalLines.findManyWithEntryDate({
        id: { in: journalLineIds },
      });
      for (const line of lines) entryIds.add(line.journalEntryId);
    }
    for (const m of resolved) {
      if (m.resultingJournalEntryId) entryIds.add(m.resultingJournalEntryId);
    }
    if (entryIds.size === 0) return entryIds;

    const reversalLines = await this.journalLines.findManyWithEntryDate({
      journalEntry: { reversalOfEntryId: { in: [...entryIds] } },
    });
    for (const line of reversalLines) entryIds.add(line.journalEntryId);

    return entryIds;
  }

  async getWorkspace(statementImportId: string): Promise<ReconciliationWorkspace> {
    const statementImport = await this.statementImports.findById(statementImportId);
    if (!statementImport) {
      throw new NotFoundError(`Statement import ${statementImportId} does not exist`);
    }
    const lines = await this.statementLines.findByImport(statementImportId);
    const matches = await this.matches.findByStatementImport(statementImportId);
    return { statementImport, statementLines: lines, matches };
  }

  async listForMoneyAccount(moneyAccountId: string): Promise<StatementImport[]> {
    return this.statementImports.findByMoneyAccount(moneyAccountId);
  }

  async confirmAmbiguousMatch(matchId: string, founderId: string): Promise<ReconciliationMatch> {
    const match = await this.getMatchOrThrow(matchId);
    this.assertType(match, ['AMBIGUOUS']);
    this.assertPending(match);

    const confirmed = await this.matches.update(matchId, {
      resolution: 'CONFIRMED',
      resolvedByFounderId: founderId,
      resolvedAt: new Date(),
    });

    if (match.statementLineId) {
      const siblings = await this.matches.findByStatementLine(match.statementLineId);
      await Promise.all(
        siblings
          .filter((sibling) => sibling.id !== matchId && sibling.resolution === 'PENDING')
          .map((sibling) =>
            this.matches.update(sibling.id, {
              resolution: 'IGNORED',
              resolvedByFounderId: founderId,
              resolvedAt: new Date(),
            }),
          ),
      );
    }

    this.publishResolved(confirmed, founderId);
    return confirmed;
  }

  /**
   * Security & Integrity Audit (2026-08-11): the journal reversal, the
   * ReconciliationMatch update, and any sibling duplicate-candidate's
   * update now all commit or roll back together inside ONE serializable
   * transaction (ReconciliationUnitOfWork) — previously each was its own
   * separate top-level call, so a crash between them could leave the
   * ledger correctly reversed while the match row stayed stuck PENDING,
   * or vice versa.
   */
  async resolveDuplicate(matchId: string, founderId: string): Promise<ReconciliationMatch> {
    const match = await this.getMatchOrThrow(matchId);
    this.assertType(match, ['DUPLICATE_CANDIDATE']);
    this.assertPending(match);
    if (!match.journalLineId) {
      throw new ValidationError(
        'This possible duplicate is not linked to anything we recorded, so there is nothing ' +
          'to undo. Mark it as kept instead, or add the missing record first.',
      );
    }

    const journalEntryId = await this.requireJournalEntryIdForLine(match.journalLineId);
    const originalEntry = await this.journal.findById(journalEntryId);
    if (!originalEntry) {
      throw new NotFoundError(
        'The record behind this possible duplicate no longer exists. Refresh the bank matching ' +
          'screen — it has changed since this page loaded.',
      );
    }

    const { reversed, reversal } = await this.reconciliationUow.runSerializable(async (ctx) => {
      const reversal = await this.journalPosting.reverseWithinTransaction(ctx, {
        originalEntryId: originalEntry.id,
        createdByFounderId: founderId,
        reason: 'Bank reconciliation: duplicate internal entry',
      });

      const reversed = await ctx.reconciliationMatchRepository.update(matchId, {
        resolution: 'REVERSED',
        resultingJournalEntryId: reversal.reversalOfOriginal.id,
        resolvedByFounderId: founderId,
        resolvedAt: new Date(),
      });

      if (match.statementLineId) {
        const siblings = await ctx.reconciliationMatchRepository.findByStatementLine(
          match.statementLineId,
        );
        const other = siblings.find(
          (s) => s.id !== matchId && s.matchType === 'DUPLICATE_CANDIDATE',
        );
        if (other && other.resolution === 'PENDING') {
          await ctx.reconciliationMatchRepository.update(other.id, {
            resolution: 'KEPT',
            resolvedByFounderId: founderId,
            resolvedAt: new Date(),
          });
        }
      }

      return { reversed, reversal };
    });

    this.publishJournalReversed(originalEntry.id, reversal, founderId);
    this.publishResolved(reversed, founderId);
    return reversed;
  }

  async investigateAnomaly(
    matchId: string,
    founderId: string,
    notes: string,
  ): Promise<ReconciliationMatch[]> {
    const match = await this.getMatchOrThrow(matchId);
    this.assertType(match, ['STATEMENT_ANOMALY']);
    if (!notes.trim()) {
      throw new ValidationError(
        'Investigating a statement anomaly requires notes describing the finding',
      );
    }
    if (!match.journalLineId) {
      throw new ValidationError(
        'This unexplained bank line is not linked to anything we recorded, so there is nothing ' +
          'to look into yet. Record what the money was for first.',
      );
    }
    const siblings = await this.matches.findByJournalLine(match.journalLineId);
    const toResolve = siblings.filter(
      (s) => s.matchType === 'STATEMENT_ANOMALY' && s.resolution === 'PENDING',
    );
    const resolved = await Promise.all(
      toResolve.map((row) =>
        this.matches.update(row.id, {
          resolution: 'INVESTIGATED',
          notes,
          resolvedByFounderId: founderId,
          resolvedAt: new Date(),
        }),
      ),
    );
    for (const row of resolved) this.publishResolved(row, founderId);
    return resolved;
  }

  /**
   * Security & Integrity Audit (2026-08-11): the reversal of the original
   * entry, the posting of its corrected replacement, and the
   * ReconciliationMatch update now all commit or roll back together
   * inside ONE serializable transaction (ReconciliationUnitOfWork) —
   * previously each was its own separate top-level call, so a crash
   * mid-sequence could leave the original reversed with no replacement
   * posted, or a replacement posted with the match still stuck PENDING.
   */
  async acceptCorrection(matchId: string, founderId: string): Promise<ReconciliationMatch> {
    const match = await this.getMatchOrThrow(matchId);
    this.assertType(match, ['WRONG_AMOUNT', 'WRONG_DATE']);
    this.assertPending(match);
    if (!match.journalLineId || !match.statementLineId) {
      throw new ValidationError(
        'A correction needs both sides: what we recorded and the matching line on the bank ' +
          'statement. One of the two is missing, so there is nothing to compare.',
      );
    }

    const statementLine = await this.statementLines.findById(match.statementLineId);
    if (!statementLine) {
      throw new NotFoundError('Statement line no longer exists');
    }
    const journalEntryId = await this.requireJournalEntryIdForLine(match.journalLineId);
    const original = await this.journal.findById(journalEntryId);
    if (!original) {
      throw new NotFoundError(
        'The record this correction applies to no longer exists. Refresh the bank matching ' +
          'screen — it has changed since this page loaded.',
      );
    }

    const { corrected, reversal, replacement } = await this.reconciliationUow.runSerializable(
      async (ctx) => {
        const reversal = await this.journalPosting.reverseWithinTransaction(ctx, {
          originalEntryId: original.id,
          createdByFounderId: founderId,
          reason: `Bank reconciliation: ${match.matchType === 'WRONG_AMOUNT' ? 'wrong amount' : 'wrong date'} correction`,
        });

        const correctedLines =
          match.matchType === 'WRONG_AMOUNT'
            ? buildCorrectedLines(original.lines, match.moneyAccountId, statementLine.amount.abs())
            : copyLinesUnchanged(original.lines);

        const replacement = await this.journalPosting.postWithinTransaction(ctx, {
          entryType: original.entryType,
          entryDate: match.matchType === 'WRONG_DATE' ? statementLine.date : original.entryDate,
          createdByFounderId: founderId,
          reason: original.reason ?? undefined,
          lines: correctedLines,
        });

        const corrected = await ctx.reconciliationMatchRepository.update(matchId, {
          resolution: 'CORRECTED',
          resultingJournalEntryId: replacement.id,
          resolvedByFounderId: founderId,
          resolvedAt: new Date(),
        });

        return { corrected, reversal, replacement };
      },
    );

    this.publishJournalReversed(original.id, reversal, founderId);
    this.publishJournalPosted(replacement);
    this.publishResolved(corrected, founderId);
    return corrected;
  }

  async classifyUnknown(
    matchId: string,
    founderId: string,
    classification: UnknownClassification,
  ): Promise<ReconciliationMatch> {
    const match = await this.getMatchOrThrow(matchId);
    this.assertType(match, ['UNKNOWN']);
    this.assertPending(match);
    if (!match.statementLineId) {
      throw new ValidationError('Unknown row has no statement line');
    }
    const statementLine = await this.statementLines.findById(match.statementLineId);
    if (!statementLine) {
      throw new NotFoundError('Statement line no longer exists');
    }

    const amount = statementLine.amount.abs().toFixed(2);
    const entryDate = statementLine.date;

    const entry = await this.postClassification(
      classification,
      match.moneyAccountId,
      amount,
      entryDate,
      founderId,
    );

    // Links this row to the new entry's own Money Account line, closing
    // the Trace loop — the only row type whose journalLineId is set at
    // resolution time rather than at creation (an UNKNOWN row starts
    // with no internal counterpart at all).
    const newMoneyLine = entry.lines.find((line) => line.moneyAccountId === match.moneyAccountId);

    const classified = await this.matches.update(matchId, {
      resolution: 'CLASSIFIED',
      resultingJournalEntryId: entry.id,
      journalLineId: newMoneyLine?.id ?? null,
      resolvedByFounderId: founderId,
      resolvedAt: new Date(),
    });

    this.publishResolved(classified, founderId);
    return classified;
  }

  private async postClassification(
    classification: UnknownClassification,
    moneyAccountId: string,
    amount: string,
    entryDate: Date,
    founderId: string,
  ) {
    switch (classification.transactionType) {
      case 'EXPENSE':
        return this.transactions.recordExpense({
          categoryAccountCode: classification.categoryAccountCode,
          amount,
          moneyAccountId,
          createdByFounderId: founderId,
          entryDate,
          description: classification.description,
        });
      case 'INCOME':
        return this.transactions.recordIncome({
          revenueAccountCode: classification.categoryAccountCode,
          amount,
          moneyAccountId,
          createdByFounderId: founderId,
          entryDate,
          description: classification.description,
        });
      case 'CAPITAL_CONTRIBUTION':
        return this.transactions.investCapital({
          founderId: classification.founderId,
          amount,
          moneyAccountId,
          createdByFounderId: founderId,
          entryDate,
        });
      case 'CAPITAL_RETURN':
        return this.transactions.returnCapital({
          founderId: classification.founderId,
          amount,
          moneyAccountId,
          createdByFounderId: founderId,
          entryDate,
        });
      case 'PROFIT_WITHDRAWAL':
        return this.transactions.withdrawProfit({
          founderId: classification.founderId,
          amount,
          moneyAccountId,
          createdByFounderId: founderId,
          entryDate,
        });
      case 'TRANSFER':
        return this.transactions.recordTransfer({
          fromMoneyAccountId: moneyAccountId,
          toMoneyAccountId: classification.otherMoneyAccountId,
          amount,
          createdByFounderId: founderId,
          entryDate,
        });
    }
  }

  async completeReconciliation(
    statementImportId: string,
    founderId: string,
  ): Promise<ReconciliationReport> {
    const statementImport = await this.statementImports.findById(statementImportId);
    if (!statementImport) {
      throw new NotFoundError(`Statement import ${statementImportId} does not exist`);
    }

    const allMatches = await this.matches.findByStatementImport(statementImportId);
    const pending = allMatches.filter((m) => m.resolution === 'PENDING');
    if (pending.length > 0) {
      throw new ValidationError(
        `${pending.length} item(s) still need resolution before this reconciliation can complete`,
      );
    }

    const bookBalance = await this.balances.getMoneyAccountBalanceAsOf(
      statementImport.moneyAccountId,
      statementImport.periodEnd,
    );
    const outstandingLines = await this.fetchCandidateJournalLines(
      statementImport.moneyAccountId,
      statementImport.periodEnd,
    );
    const outstandingTotal = outstandingLines.reduce(
      (sum, line) => sum.plus(line.amount),
      new Prisma.Decimal(0),
    );
    const adjustedBookBalance = bookBalance.minus(outstandingTotal);
    const difference = statementImport.closingBalance.minus(adjustedBookBalance);

    if (!difference.equals(0)) {
      // The direction goes in words, never in a minus sign on the figure —
      // "-৳ 230" leaves the reader to work out which side is short.
      const direction = difference.greaterThan(0) ? 'more than' : 'less than';
      throw new ValidationError(
        'The statement and your own figures do not agree yet, so this bank matching cannot be ' +
          `finished. The statement ends at ${formatTaka(statementImport.closingBalance.toFixed(2))}, ` +
          `and your own figure comes to ${formatTaka(adjustedBookBalance.toFixed(2))} once items ` +
          `not yet through the bank are taken out — ${formatTaka(difference.toFixed(2))} ` +
          `${direction} your own figure. Explain or resolve every remaining difference first.`,
        { reference: 'Architecture §12.2' },
      );
    }

    // §12.3's "confirmed deposits/withdrawals" — the sum of statement-line
    // amounts for rows that reconciled cleanly this period (a straight
    // MATCHED/CONFIRMED, or a WRONG_AMOUNT/WRONG_DATE that was corrected,
    // or an UNKNOWN that was classified — every case where the statement
    // line now has a confirmed internal counterpart). Money, not a count
    // (the *Count fields below cover counting).
    const confirmedStatementLineIds = new Set(
      allMatches
        .filter(
          (m) =>
            (m.matchType === 'MATCHED' && m.resolution === 'CONFIRMED') ||
            (m.matchType === 'WRONG_AMOUNT' && m.resolution === 'CORRECTED') ||
            (m.matchType === 'WRONG_DATE' && m.resolution === 'CORRECTED') ||
            (m.matchType === 'UNKNOWN' && m.resolution === 'CLASSIFIED'),
        )
        .map((m) => m.statementLineId)
        .filter((id): id is string => id !== null),
    );
    const statementLinesForImport = await this.statementLines.findByImport(statementImportId);
    const confirmedTotal = statementLinesForImport
      .filter((line) => confirmedStatementLineIds.has(line.id))
      .reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0));

    const report = await this.reports.create({
      id: generateId(),
      statementImportId,
      openingBalance: statementImport.openingBalance,
      closingBalance: statementImport.closingBalance,
      confirmedTotal,
      outstandingTotal,
      adjustedBookBalance,
      difference,
      unknownCount: allMatches.filter((m) => m.matchType === 'UNKNOWN').length,
      duplicateCount: allMatches.filter((m) => m.matchType === 'DUPLICATE_CANDIDATE').length,
      anomalyCount: allMatches.filter((m) => m.matchType === 'STATEMENT_ANOMALY').length,
      correctionCount: allMatches.filter(
        (m) => m.matchType === 'WRONG_AMOUNT' || m.matchType === 'WRONG_DATE',
      ).length,
      generatedByFounderId: founderId,
    });

    await this.statementImports.markCompleted(statementImportId, new Date());

    this.events.publish(
      createEvent('reconciliation.completed', {
        statementImportId,
        moneyAccountId: statementImport.moneyAccountId,
        reportId: report.id,
        completedByFounderId: founderId,
      }),
    );

    return report;
  }

  async getLatestReport(statementImportId: string): Promise<ReconciliationReport | null> {
    return this.reports.findLatestByImport(statementImportId);
  }

  async reopenReconciliation(
    statementImportId: string,
    founderId: string,
  ): Promise<StatementImport> {
    const statementImport = await this.statementImports.findById(statementImportId);
    if (!statementImport) {
      throw new NotFoundError(`Statement import ${statementImportId} does not exist`);
    }
    if (statementImport.status !== 'COMPLETED') {
      throw new ValidationError('Only a completed reconciliation can be reopened');
    }

    const reopened = await this.statementImports.reopen(statementImportId);

    // Reopen policy (founder decision 2026-07-21): every reopen is
    // written to the Audit Trail explicitly, not inferred from a status
    // change elsewhere.
    this.events.publish(
      createEvent('reconciliation.reopened', {
        statementImportId,
        moneyAccountId: statementImport.moneyAccountId,
        reopenedByFounderId: founderId,
      }),
    );

    return reopened;
  }

  private async getMatchOrThrow(matchId: string) {
    const match = await this.matches.findById(matchId);
    if (!match) {
      throw new NotFoundError(`Reconciliation match ${matchId} does not exist`);
    }
    return match;
  }

  private assertType(match: { matchType: string }, allowed: string[]): void {
    if (!allowed.includes(match.matchType)) {
      throw new ValidationError(`This action does not apply to a ${match.matchType} row`);
    }
  }

  private assertPending(match: { resolution: string }): void {
    if (match.resolution !== 'PENDING') {
      throw new ConflictError(`This item was already resolved (${match.resolution})`);
    }
  }

  private async requireJournalEntryIdForLine(journalLineId: string): Promise<string> {
    const lines = await this.journalLines.findManyWithEntryDate({ id: journalLineId });
    const line = lines[0];
    if (!line) {
      throw new NotFoundError(
        `We could not find what this bank line was matched to (${journalLineId}). Refresh the ` +
          'bank matching screen and try again.',
      );
    }
    return line.journalEntryId;
  }

  private publishResolved(
    match: { id: string; moneyAccountId: string; matchType: string; resolution: string },
    founderId: string,
  ): void {
    this.events.publish(
      createEvent('reconciliation.matchResolved', {
        matchId: match.id,
        moneyAccountId: match.moneyAccountId,
        matchType: match.matchType,
        resolution: match.resolution,
        resolvedByFounderId: founderId,
      }),
    );
  }

  /** Best-effort, post-commit only (same rule as JournalPostingService's
   * own publishPosted) — acceptCorrection's transaction has already
   * committed by the time this runs. Mirrors post()'s own event set
   * exactly, since postWithinTransaction itself never publishes
   * anything — Dashboard/Timeline/Audit Trail must see this replacement
   * entry exactly like any other normal posting. */
  private publishJournalPosted(entry: JournalEntryWithLines): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
          entryType: entry.entryType,
          createdByFounderId: entry.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('reference-number.assigned', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
        }),
      );

      const equityFounderIds = [
        ...new Set(entry.lines.flatMap((line) => (line.founderId ? [line.founderId] : []))),
      ];
      if (equityFounderIds.length > 0) {
        this.events.publish(
          createEvent('equity.changed', { founderIds: equityFounderIds, entryId: entry.id }),
        );
      }
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit publisher.
    }
  }

  /** Best-effort, post-commit only — acceptCorrection/resolveDuplicate's
   * transaction has already committed by the time this runs. Mirrors
   * reverse()'s own event set exactly, since reverseWithinTransaction
   * itself never publishes anything. */
  private publishJournalReversed(
    originalEntryId: string,
    result: ReversalResult,
    founderId: string,
  ): void {
    try {
      this.events.publish(
        createEvent('journal.reversed', {
          originalEntryId,
          reversalEntryId: result.reversalOfOriginal.id,
          allocationReversalEntryId: result.reversalOfAllocation?.id ?? null,
          createdByFounderId: founderId,
        }),
      );

      const equityFounderIds = [
        ...new Set(
          [
            ...result.reversalOfOriginal.lines,
            ...(result.reversalOfAllocation?.lines ?? []),
          ].flatMap((line) => (line.founderId ? [line.founderId] : [])),
        ),
      ];
      if (equityFounderIds.length > 0) {
        this.events.publish(
          createEvent('equity.changed', {
            founderIds: equityFounderIds,
            entryId: result.reversalOfOriginal.id,
          }),
        );
      }
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit publisher.
    }
  }
}

export const reconciliationService = new ReconciliationServiceImpl();
