import type { Receipt } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateReceiptData, ReceiptRepository } from './types.js';

export class PrismaReceiptRepository implements ReceiptRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateReceiptData): Promise<Receipt> {
    return this.db.receipt.create({ data });
  }

  async findByInvoice(invoiceId: string): Promise<Receipt[]> {
    return this.db.receipt.findMany({ where: { invoiceId }, orderBy: { receivedDate: 'asc' } });
  }

  async findById(id: string): Promise<Receipt | null> {
    return this.db.receipt.findUnique({ where: { id } });
  }
}

export const receiptRepository = new PrismaReceiptRepository();
