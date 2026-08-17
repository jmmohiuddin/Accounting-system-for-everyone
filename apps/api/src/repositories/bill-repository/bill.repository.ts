import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  BillListFilter,
  BillRepository,
  BillWithDetails,
  BillWithPayments,
  CreateBillData,
} from './types.js';

/** Everything the live settlement calculation needs, in one round trip.
 * Declared once so `findMany` and `findById` can never drift apart —
 * the same bill reporting two different outstanding balances depending on
 * which read produced it is exactly the class of bug this prevents.
 * Mirrors invoice.repository.ts's SETTLEMENT_INCLUDE. */
const SETTLEMENT_INCLUDE = {
  payments: { include: { allocations: true } },
  // The PAYMENT is included on each allocation for the same reason
  // invoice.repository.ts includes the receipt: an allocation has no
  // business date of its own, and the date that decides which period a
  // settlement belongs to is the payment's `paidDate`, not the row's
  // `createdAt`.
  paymentAllocations: { include: { payment: true } },
  // FR-87 — a bill's outstanding balance is not knowable without them.
  vendorCreditNotes: true,
} as const;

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
        journalEntryId: data.journalEntryId,
        lines: { create: data.lines },
      },
      include: { lines: true, ...SETTLEMENT_INCLUDE },
    });
  }

  async findMany(filter: BillListFilter = {}): Promise<BillWithPayments[]> {
    return this.db.bill.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.vendorId ? { vendorId: filter.vendorId } : {}),
      },
      include: SETTLEMENT_INCLUDE,
      orderBy: { billDate: 'desc' },
    });
  }

  async findById(id: string): Promise<BillWithDetails | null> {
    return this.db.bill.findUnique({
      where: { id },
      include: { lines: true, ...SETTLEMENT_INCLUDE },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.bill.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const billRepository = new PrismaBillRepository();
