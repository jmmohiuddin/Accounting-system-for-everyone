import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateInvoiceData,
  InvoiceListFilter,
  InvoiceRepository,
  InvoiceWithDetails,
  InvoiceWithReceipts,
} from './types.js';

export class PrismaInvoiceRepository implements InvoiceRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateInvoiceData): Promise<InvoiceWithDetails> {
    return this.db.invoice.create({
      data: {
        id: data.id,
        clientId: data.clientId,
        dealId: data.dealId,
        revenueAccountId: data.revenueAccountId,
        createdByFounderId: data.createdByFounderId,
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        subtotal: data.subtotal,
        vatExempt: data.vatExempt,
        vatExemptReason: data.vatExemptReason,
        vatAmount: data.vatAmount,
        lines: { create: data.lines },
      },
      include: { lines: true, receipts: true },
    });
  }

  async findMany(filter: InvoiceListFilter = {}): Promise<InvoiceWithReceipts[]> {
    return this.db.invoice.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.clientId ? { clientId: filter.clientId } : {}),
        ...(filter.dealId ? { dealId: filter.dealId } : {}),
      },
      include: { receipts: true },
      orderBy: { issueDate: 'desc' },
    });
  }

  async findById(id: string): Promise<InvoiceWithDetails | null> {
    return this.db.invoice.findUnique({
      where: { id },
      include: { lines: true, receipts: true },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.invoice.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const invoiceRepository = new PrismaInvoiceRepository();
