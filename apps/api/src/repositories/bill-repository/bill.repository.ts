import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  BillListFilter,
  BillRepository,
  BillWithDetails,
  BillWithPayments,
  CreateBillData,
} from './types.js';

export class PrismaBillRepository implements BillRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateBillData): Promise<BillWithDetails> {
    return this.db.bill.create({
      data: {
        id: data.id,
        vendorId: data.vendorId,
        categoryAccountId: data.categoryAccountId,
        createdByFounderId: data.createdByFounderId,
        billDate: data.billDate,
        dueDate: data.dueDate,
        subtotal: data.subtotal,
        vendorReferenceNumber: data.vendorReferenceNumber,
        lines: { create: data.lines },
      },
      include: { lines: true, payments: true },
    });
  }

  async findMany(filter: BillListFilter = {}): Promise<BillWithPayments[]> {
    return this.db.bill.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.vendorId ? { vendorId: filter.vendorId } : {}),
      },
      include: { payments: true },
      orderBy: { billDate: 'desc' },
    });
  }

  async findById(id: string): Promise<BillWithDetails | null> {
    return this.db.bill.findUnique({
      where: { id },
      include: { lines: true, payments: true },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.bill.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const billRepository = new PrismaBillRepository();
