import type { StockCount } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateStockCountData,
  CreateStockCountLineData,
  StockCountRepository,
  StockCountWithLines,
} from './types.js';

export class PrismaStockCountRepository implements StockCountRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateStockCountData): Promise<StockCount> {
    return this.db.stockCount.create({
      data: {
        id: data.id,
        countDate: data.countDate,
        inventorySystem: data.inventorySystem,
        notes: data.notes ?? null,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findById(id: string): Promise<StockCount | null> {
    return this.db.stockCount.findUnique({ where: { id } });
  }

  async findWithLines(id: string): Promise<StockCountWithLines | null> {
    return this.db.stockCount.findUnique({
      where: { id },
      include: {
        lines: {
          include: { product: { select: { id: true, sku: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async findMany(limit?: number): Promise<StockCount[]> {
    return this.db.stockCount.findMany({
      orderBy: [{ countDate: 'desc' }, { createdAt: 'desc' }],
      ...(limit ? { take: limit } : {}),
    });
  }

  async replaceLines(stockCountId: string, lines: CreateStockCountLineData[]): Promise<boolean> {
    const count = await this.db.stockCount.findUnique({
      where: { id: stockCountId },
      select: { status: true },
    });
    if (!count || count.status === 'COMPLETED') return false;

    await this.db.stockCountLine.deleteMany({ where: { stockCountId } });
    if (lines.length > 0) await this.db.stockCountLine.createMany({ data: lines });
    // A count with lines is being worked on, not merely opened. The status
    // moves with the fact rather than being a second thing to remember.
    await this.db.stockCount.update({
      where: { id: stockCountId },
      data: { status: lines.length > 0 ? 'COUNTING' : 'DRAFT' },
    });
    return true;
  }

  async markCompleted(
    id: string,
    data: { journalEntryId: string | null; completedAt: Date },
  ): Promise<boolean> {
    const result = await this.db.stockCount.updateMany({
      where: { id, status: { not: 'COMPLETED' } },
      data: {
        status: 'COMPLETED',
        journalEntryId: data.journalEntryId,
        completedAt: data.completedAt,
      },
    });
    return result.count === 1;
  }
}

export const stockCountRepository = new PrismaStockCountRepository();
