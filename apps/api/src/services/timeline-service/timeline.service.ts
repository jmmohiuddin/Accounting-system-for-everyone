import { Prisma } from '@prisma/client';
import { journalQueryService } from '../journal-query-service/journal-query.service.js';
import type { JournalQueryService } from '../journal-query-service/types.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type { TimelineEntry, TimelineFilters, TimelinePage, TimelineService } from './types.js';

/** Entry types that never appear as their own standalone Timeline row
 * (Architecture TL-08) — they are automatic consequences of another entry,
 * not something a founder "did." Still fully queryable directly via
 * Journal Query Service / Trace (AT-05); just excluded from the feed. */
const SUPPRESSED_FROM_TIMELINE = new Set(['PROFIT_ALLOCATION', 'LOSS_ALLOCATION']);

const PLAIN_LANGUAGE_DESCRIPTIONS: Partial<Record<string, string>> = {
  REVENUE: 'Client payment received',
  EXPENSE: 'Expense paid',
  CAPITAL_CONTRIBUTION: 'Capital invested',
  CAPITAL_RETURN: 'Capital returned',
  PROFIT_WITHDRAWAL: 'Profit withdrawn',
  TRANSFER: 'Money moved',
  ASSET_CONVERSION: 'Company asset purchased',
  ASSET_DISPOSAL: 'Company asset disposed',
  FOUNDER_LOAN: 'Founder loan advanced',
  FOUNDER_LOAN_REPAYMENT: 'Founder loan repaid',
  OPENING_BALANCE: 'Opening balance',
};

export class TimelineServiceImpl implements TimelineService {
  constructor(private readonly journalQuery: JournalQueryService = journalQueryService) {}

  async getFeed(
    filters: TimelineFilters = {},
    pagination: Parameters<JournalQueryService['list']>[1] = {},
  ): Promise<TimelinePage> {
    // Over-fetch a little to absorb TL-08 suppression without under-filling
    // a page — a simple, honest tradeoff for Phase 1A's data volume
    // (Architecture Audit finding F13: not a real concern at this scale).
    const requestedLimit = pagination.limit ?? 50;
    const { entries, nextCursor } = await this.journalQuery.list(
      {
        founderId: filters.founderId,
        entryType: filters.entryType,
        moneyAccountId: filters.moneyAccountId,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      },
      { ...pagination, limit: requestedLimit + SUPPRESSED_FROM_TIMELINE.size * 2 },
    );

    const items = entries
      .filter((entry) => !SUPPRESSED_FROM_TIMELINE.has(entry.entryType))
      .slice(0, requestedLimit)
      .map(toTimelineEntry);

    return { items, nextCursor };
  }
}

function toTimelineEntry(entry: JournalEntryWithLines): TimelineEntry {
  return {
    id: entry.id,
    referenceNumber: entry.referenceNumber,
    entryType: entry.entryType,
    date: entry.entryDate,
    description: describeEntry(entry),
    amount: computeHeadlineAmount(entry),
    founderId: entry.lines.find((l) => l.founderId)?.founderId ?? entry.createdByFounderId,
    reversalOfEntryId: entry.reversalOfEntryId,
  };
}

/** Exported for direct, DB-independent unit testing. */
export function describeEntry(entry: JournalEntryWithLines): string {
  if (entry.entryType === 'REVERSAL') {
    return `Correction (reverses an earlier entry)`;
  }
  return PLAIN_LANGUAGE_DESCRIPTIONS[entry.entryType] ?? entry.entryType;
}

/**
 * Signed headline amount for one Timeline row (TL-03). Positive money
 * lines (money arriving at a location) take priority as the headline
 * figure — this is what makes a Transfer show its destination amount
 * rather than netting to zero across its two equal-and-opposite legs.
 */
/** Exported for direct, DB-independent unit testing. */
export function computeHeadlineAmount(entry: JournalEntryWithLines): Prisma.Decimal | null {
  const moneyLines = entry.lines.filter((line) => line.moneyAccountId !== null);
  if (moneyLines.length === 0) {
    return null;
  }

  const inflow = moneyLines.reduce((sum, line) => {
    const net = line.debit.minus(line.credit);
    return net.isPositive() ? sum.plus(net) : sum;
  }, new Prisma.Decimal(0));
  if (inflow.greaterThan(0)) {
    return inflow;
  }

  return moneyLines.reduce(
    (sum, line) => sum.plus(line.debit.minus(line.credit)),
    new Prisma.Decimal(0),
  );
}

export const timelineService = new TimelineServiceImpl();
