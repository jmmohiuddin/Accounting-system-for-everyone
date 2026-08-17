import type { ReceiptAllocation } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateReceiptAllocationData, ReceiptAllocationRepository } from './types.js';

export class PrismaReceiptAllocationRepository implements ReceiptAllocationRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateReceiptAllocationData): Promise<ReceiptAllocation> {
    return this.db.receiptAllocation.create({ data });
  }

  async findByReceipt(receiptId: string): Promise<ReceiptAllocation[]> {
    return this.db.receiptAllocation.findMany({ where: { receiptId } });
  }

  async findByInvoice(invoiceId: string): Promise<ReceiptAllocation[]> {
    return this.db.receiptAllocation.findMany({ where: { invoiceId } });
  }
}

export const receiptAllocationRepository = new PrismaReceiptAllocationRepository();
