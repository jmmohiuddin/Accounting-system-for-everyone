import type { JournalEntry, Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  JournalEntryCreateData,
  JournalEntryWithLines,
  JournalPage,
  JournalPaginationOptions,
  JournalQueryFilters,
  JournalRepository,
} from './types.js';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

/**
 * What every read of an entry carries.
 *
 * `reversedByEntry` is a BACK-relation, not a column: the link lives on the
 * reversing row as `reversal_of_entry_id`, so an entry cannot say "I was
 * reversed" from its own row. Without this include the cross-link only works
 * from the reversal's side, and an entry's own page can never show that a
 * correction exists for it (FR-46). `select: { id: true }` keeps it to the
 * one field the DTO exposes rather than loading a second whole entry.
 *
 * `sourceType`/`sourceId` need no include — they are plain columns and come
 * back with the row.
 */
const ENTRY_INCLUDE = {
  lines: true,
  reversedByEntry: { select: { id: true } },
} as const;

export class PrismaJournalRepository implements JournalRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: JournalEntryCreateData): Promise<JournalEntry> {
    return this.db.journalEntry.create({ data });
  }

  async findById(id: string): Promise<JournalEntryWithLines | null> {
    return this.db.journalEntry.findUnique({ where: { id }, include: ENTRY_INCLUDE });
  }

  async findByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines | null> {
    return this.db.journalEntry.findUnique({
      where: { referenceNumber },
      include: ENTRY_INCLUDE,
    });
  }

  async findFirstBySourceEntryId(sourceEntryId: string): Promise<JournalEntryWithLines | null> {
    return this.db.journalEntry.findFirst({ where: { sourceEntryId }, include: ENTRY_INCLUDE });
  }

  async findManyBySource(sourceType: string, sourceId: string): Promise<JournalEntryWithLines[]> {
    return this.db.journalEntry.findMany({
      where: { sourceType, sourceId },
      include: ENTRY_INCLUDE,
      // serverCreatedAt, not entryDate: every entry one action produces
      // usually shares an entryDate (all four closing entries are dated the
      // period end), so only the server clock distinguishes their order.
      orderBy: [{ serverCreatedAt: 'asc' }, { id: 'asc' }],
    });
  }

  async findMany(
    filters: JournalQueryFilters = {},
    pagination: JournalPaginationOptions = {},
  ): Promise<JournalPage> {
    const where = buildWhere(filters);
    const take = Math.min(pagination.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

    const entries = await this.db.journalEntry.findMany({
      where,
      include: ENTRY_INCLUDE,
      orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(pagination.cursor ? { cursor: { id: pagination.cursor }, skip: 1 } : {}),
    });

    const hasMore = entries.length > take;
    const page = hasMore ? entries.slice(0, take) : entries;
    return { entries: page, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null };
  }
}

function buildWhere(filters: JournalQueryFilters): Prisma.JournalEntryWhereInput {
  const conditions: Prisma.JournalEntryWhereInput[] = [];

  if (filters.entryType) {
    conditions.push({ entryType: filters.entryType });
  }
  if (filters.founderId) {
    conditions.push({
      OR: [
        { createdByFounderId: filters.founderId },
        { lines: { some: { founderId: filters.founderId } } },
      ],
    });
  }
  if (filters.accountId) {
    conditions.push({ lines: { some: { accountId: filters.accountId } } });
  }
  if (filters.moneyAccountId) {
    conditions.push({ lines: { some: { moneyAccountId: filters.moneyAccountId } } });
  }
  if (filters.dateFrom || filters.dateTo) {
    conditions.push({
      entryDate: {
        ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { lte: filters.dateTo } : {}),
      },
    });
  }

  return conditions.length > 0 ? { AND: conditions } : {};
}

export const journalRepository = new PrismaJournalRepository();
