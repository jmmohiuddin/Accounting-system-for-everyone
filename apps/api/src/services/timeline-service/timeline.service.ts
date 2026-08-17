import { Prisma } from '@prisma/client';
import { journalQueryService } from '../journal-query-service/journal-query.service.js';
import type { JournalQueryService } from '../journal-query-service/types.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type { TimelineEntry, TimelineFilters, TimelinePage, TimelineService } from './types.js';

/** Entry types that never appear as their own standalone Timeline row
 * (Architecture TL-08) — they are automatic consequences of another entry,
 * not something a founder "did." Still fully queryable directly via
 * Journal Query Service / Trace (AT-05); just excluded from the feed.
 *
 * DELIBERATELY EMPTY, not forgotten. Its only members were
 * PROFIT_ALLOCATION and LOSS_ALLOCATION, the entry types of the 50/50
 * profit sweep, which is retired — PRD §11.6 supersedes the old fixed
 * two-founder rule, and Close Service's four-step close is now the single
 * path by which profit reaches equity. No entry type qualifies today, so
 * the feed shows everything.
 *
 * The set stays because the RULE it encodes has not gone anywhere: the
 * next engine that derives an entry automatically from another one needs
 * exactly this, and rediscovering the requirement costs far more than an
 * empty Set. Add the type here rather than filtering inline at the call
 * site. `apps/web/src/lib/journal-entry-type.ts` keeps the mirror of this
 * set for the same reason — the Timeline's type-filter must never offer an
 * option that can return nothing. */
export const SUPPRESSED_FROM_TIMELINE = new Set<string>();

/**
 * Preferred label, keyed by the entry's PROVENANCE (`sourceType`, FR-46).
 *
 * Checked before the entry-type map below, because under accrual the entry
 * type alone no longer identifies what happened. Issuing an invoice and
 * receiving an ad-hoc payment are both `REVENUE`; settling an invoice and
 * moving money between your own accounts are both `TRANSFER`. Labelling a
 * settlement "Client payment received" was right under cash basis and is
 * wrong now — the money arriving is not the sale, and the whole point of the
 * accrual change is that those are different events on different dates.
 *
 * `sourceType` is the field that distinguishes them, which is what it was
 * added for.
 */
const PLAIN_LANGUAGE_BY_SOURCE: Partial<Record<string, string>> = {
  INVOICE: 'Invoice issued to a client',
  RECEIPT: 'Client paid an invoice',
  BILL: 'Bill received from a supplier',
  PAYMENT: "Supplier's bill paid",
  CREDIT_NOTE: 'Credit issued to a client',
  LOAN: 'Loan activity',
  OPENING_BALANCE: 'Opening balance brought forward',
  ACCRUAL_MIGRATION: 'Books converted to accrual basis',
  'adjustment-schedule': 'Period-end adjustment',
};

const PLAIN_LANGUAGE_DESCRIPTIONS: Partial<Record<string, string>> = {
  // Reached only when `sourceType` is absent — an ad-hoc income or expense
  // recorded directly, with no invoice or bill behind it.
  REVENUE: 'Income received',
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
  // Provenance first (see PLAIN_LANGUAGE_BY_SOURCE), entry type second, and
  // the raw type only if neither knows the answer — a row with no label at
  // all is worse than one labelled by its type.
  if (entry.sourceType) {
    const bySource = PLAIN_LANGUAGE_BY_SOURCE[entry.sourceType];
    if (bySource) return bySource;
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
