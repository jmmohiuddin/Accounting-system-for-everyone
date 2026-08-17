import type { CloseChecklistItem } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CloseChecklistItemCreateData,
  CloseChecklistItemUpdateData,
  CloseChecklistRepository,
} from './types.js';

export class PrismaCloseChecklistRepository implements CloseChecklistRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async createMany(items: CloseChecklistItemCreateData[]): Promise<void> {
    // createMany is correct here and wrong in JournalPostingService for the
    // same underlying reason, arrived at from opposite directions: these
    // rows carry an explicit `sequence` column, so their order is a stored
    // fact rather than an insertion artefact, and nothing needs the created
    // rows back (the caller re-reads through findByCloseRun, which sorts).
    await this.db.closeChecklistItem.createMany({ data: items });
  }

  async findByCloseRun(closeRunId: string): Promise<CloseChecklistItem[]> {
    return this.db.closeChecklistItem.findMany({
      where: { closeRunId },
      orderBy: { sequence: 'asc' },
    });
  }

  async findByKey(closeRunId: string, itemKey: string): Promise<CloseChecklistItem | null> {
    return this.db.closeChecklistItem.findUnique({
      where: { closeRunId_itemKey: { closeRunId, itemKey } },
    });
  }

  async update(id: string, data: CloseChecklistItemUpdateData): Promise<CloseChecklistItem> {
    return this.db.closeChecklistItem.update({
      where: { id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.blockerReason !== undefined ? { blockerReason: data.blockerReason } : {}),
        ...(data.skipReason !== undefined ? { skipReason: data.skipReason } : {}),
        ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
      },
    });
  }
}

export const closeChecklistRepository = new PrismaCloseChecklistRepository();
