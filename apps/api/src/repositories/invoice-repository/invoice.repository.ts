import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateInvoiceData,
  InvoiceListFilter,
  InvoiceRepository,
  InvoiceWithDetails,
  InvoiceWithReceipts,
} from './types.js';

/** Everything the live settlement calculation needs, in one round trip —
 * see InvoiceWithReceipts' own comment for why each of the three is
 * load-bearing rather than convenience. Declared once so `findMany` and
 * `findById` can never drift apart, which would make the same invoice
 * report two different outstanding balances depending on which read
 * produced it. */
const SETTLEMENT_INCLUDE = {
  receipts: { include: { allocations: true } },
  // The RECEIPT is included on each allocation, not for convenience: an
  // allocation has no business date of its own. It carries `createdAt`,
  // which is when the row was written, and the date that decides which
  // PERIOD a settlement belongs to is the receipt's `receivedDate`. A
  // receipt backdated into last month and allocated today differs in those
  // two by weeks, and an as-at aging report that used `createdAt` would put
  // the money in the wrong period while looking entirely correct.
  receiptAllocations: { include: { receipt: true } },
  creditNotes: true,
} as const;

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
        creditLimitAtIssue: data.creditLimitAtIssue ?? null,
        outstandingAfterIssue: data.outstandingAfterIssue ?? null,
        creditLimitOverage: data.creditLimitOverage ?? null,
        journalEntryId: data.journalEntryId,
        lines: { create: data.lines },
      },
      include: { lines: true, ...SETTLEMENT_INCLUDE },
    });
  }

  async findMany(filter: InvoiceListFilter = {}): Promise<InvoiceWithReceipts[]> {
    return this.db.invoice.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.clientId ? { clientId: filter.clientId } : {}),
        ...(filter.dealId ? { dealId: filter.dealId } : {}),
      },
      include: SETTLEMENT_INCLUDE,
      orderBy: { issueDate: 'desc' },
    });
  }

  async findById(id: string): Promise<InvoiceWithDetails | null> {
    return this.db.invoice.findUnique({
      where: { id },
      include: { lines: true, ...SETTLEMENT_INCLUDE },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.invoice.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const invoiceRepository = new PrismaInvoiceRepository();
