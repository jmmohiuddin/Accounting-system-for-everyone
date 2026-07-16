import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { NotFoundError } from '../../errors/AppError.js';
import type { JournalEntryWithLines } from '../journal-posting/types.js';
import type {
  JournalQueryFilters,
  JournalQueryPage,
  JournalQueryService,
  PaginationOptions,
} from './types.js';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export class JournalQueryServiceImpl implements JournalQueryService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async getById(id: string): Promise<JournalEntryWithLines> {
    const entry = await this.db.journalEntry.findUnique({
      where: { id },
      include: { lines: true },
    });
    if (!entry) {
      throw new NotFoundError(`Journal entry ${id} does not exist`);
    }
    return entry;
  }

  async getByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines> {
    const entry = await this.db.journalEntry.findUnique({
      where: { referenceNumber },
      include: { lines: true },
    });
    if (!entry) {
      throw new NotFoundError(`Journal entry ${referenceNumber} does not exist`);
    }
    return entry;
  }

  async list(
    filters: JournalQueryFilters = {},
    pagination: PaginationOptions = {},
  ): Promise<JournalQueryPage> {
    const where = buildWhere(filters);
    const take = Math.min(pagination.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

    const entries = await this.db.journalEntry.findMany({
      where,
      include: { lines: true },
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

export const journalQueryService = new JournalQueryServiceImpl();
