import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Account, Bill, BillLine, MoneyAccount, Payment, Vendor } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { VendorDueServiceImpl } from '../../../src/services/vendor-due-service/vendor-due.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { VendorRepository } from '../../../src/repositories/vendor-repository/types.js';
import type {
  BillRepository,
  BillWithDetails,
} from '../../../src/repositories/bill-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  PaymentUnitOfWork,
  PaymentWriteContext,
} from '../../../src/repositories/payment-unit-of-work/types.js';
import type { PaymentRepository } from '../../../src/repositories/payment-repository/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
} from '../../../src/services/journal-posting/types.js';

/**
 * Service-level orchestration rules NOT already covered by
 * due-calculation.test.ts / vendor-due-service/due-calculation.ts's own
 * unit coverage: validation guards, NotFoundError paths, and — the
 * highest-risk behavior founder decision 2026-07-23 specifically called
 * for — that recordPayment calls JournalPostingService.postWithinTransaction
 * and PaymentRepository.create inside the SAME PaymentUnitOfWork
 * transaction, never as two separate calls. Mirrors
 * client-due-service/client-due.service.test.ts exactly, adapted for
 * Vendor Due's asymmetries: no VAT anywhere, dueDate is mandatory and
 * founder-supplied (never computed), and a payment is an EXPENSE-type
 * outflow rather than a REVENUE-type inflow.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

class FakeVendorRepo implements VendorRepository {
  rows = new Map<string, Vendor>();
  async create(data: Parameters<VendorRepository['create']>[0]) {
    const row = {
      ...data,
      contactInfo: data.contactInfo ?? null,
      archivedAt: null,
      createdAt: new Date(),
    } as Vendor;
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<VendorRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter((v) => filter.includeArchived || !v.archivedAt);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<VendorRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const updated = { ...row, ...data };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

class FakeBillRepo implements BillRepository {
  rows = new Map<string, Bill & { lines: BillLine[]; payments: Payment[] }>();
  private seq = 0;
  async create(data: Parameters<BillRepository['create']>[0]): Promise<BillWithDetails> {
    this.seq += 1;
    const lines: BillLine[] = data.lines.map((l) => ({
      id: l.id,
      billId: data.id,
      description: l.description,
      amount: d(String(l.amount)),
    }));
    const row = {
      id: data.id,
      vendorId: data.vendorId,
      billNumber: `BILL-2026-${String(this.seq).padStart(6, '0')}`,
      vendorReferenceNumber: data.vendorReferenceNumber ?? null,
      billDate: data.billDate,
      dueDate: data.dueDate,
      categoryAccountId: data.categoryAccountId,
      subtotal: d(String(data.subtotal)),
      createdByFounderId: data.createdByFounderId,
      archivedAt: null,
      createdAt: new Date(),
      lines,
      payments: [] as Payment[],
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<BillRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter(
      (b) =>
        (filter.includeArchived || !b.archivedAt) &&
        (!filter.vendorId || b.vendorId === filter.vendorId),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
  /** Test-only helper: attach a payment directly to an in-memory bill,
   * bypassing recordPayment's own transaction (used to set up
   * already-partially-paid fixtures). */
  attachPayment(billId: string, payment: Payment) {
    const row = this.rows.get(billId)!;
    row.payments.push(payment);
  }
}

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

const EXPENSE_ACCOUNT: Account = {
  id: 'account-expense',
  code: '6400',
  name: 'Professional Fees',
  type: 'EXPENSE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const BANK_GL_ACCOUNT: Account = {
  id: 'account-bank-gl',
  code: '1100',
  name: 'Bank Account(s)',
  type: 'ASSET',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

function inDays(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

describe('VendorDueServiceImpl', () => {
  let vendors: FakeVendorRepo;
  let bills: FakeBillRepo;
  let accounts: AccountRepository;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let paymentUow: PaymentUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: VendorDueServiceImpl;
  let postedInputs: unknown[];
  let createdPayments: unknown[];

  beforeEach(() => {
    vendors = new FakeVendorRepo();
    bills = new FakeBillRepo();
    postedInputs = [];
    createdPayments = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(async (code: string) =>
        code === '6400' ? EXPENSE_ACCOUNT : code === '1100' ? BANK_GL_ACCOUNT : null,
      ),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      getByCodeOrThrow: vi.fn(async (code: string) => {
        if (code === '1100') return BANK_GL_ACCOUNT;
        throw new NotFoundError(`Account ${code} does not exist`);
      }),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(),
    };

    moneyAccounts = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => (id === MONEY_ACCOUNT.id ? MONEY_ACCOUNT : null)),
      archive: vi.fn(),
      rename: vi.fn(),
    };

    journalPosting = {
      post: vi.fn(),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(async (_ctx, input) => {
        postedInputs.push(input);
        return {
          id: generateId(),
          entryType: input.entryType,
          referenceNumber: 'JE-2026-000001',
          entryDate: input.entryDate ?? new Date(),
          serverCreatedAt: new Date(),
          createdByFounderId: input.createdByFounderId,
          reason: input.reason ?? null,
          reversalOfEntryId: null,
          sourceEntryId: null,
          lines: input.lines.map((l: JournalLineInput) => ({ ...l, id: generateId() })),
        };
      }),
      reverseWithinTransaction: vi.fn(),
    };

    const fakePaymentRepo: PaymentRepository = {
      create: vi.fn(async (data) => {
        createdPayments.push(data);
        const row: Payment = {
          id: data.id,
          billId: data.billId,
          amount: d(String(data.amount)),
          moneyAccountId: data.moneyAccountId,
          paidDate: data.paidDate,
          journalEntryId: data.journalEntryId,
          createdByFounderId: data.createdByFounderId,
          createdAt: new Date(),
        };
        bills.attachPayment(data.billId, row);
        return row;
      }),
      findByBill: vi.fn(async () => []),
      findById: vi.fn(async () => null),
    };

    paymentUow = {
      runSerializable: async <T>(fn: (ctx: PaymentWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          paymentRepository: fakePaymentRepo,
        }),
    };

    events = fakeEvents();

    service = new VendorDueServiceImpl(
      vendors,
      bills,
      accounts,
      moneyAccounts,
      journalPosting,
      paymentUow,
      events,
    );
  });

  describe('createVendor', () => {
    it('rejects a blank name', async () => {
      await expect(service.createVendor({ name: '   ' })).rejects.toThrow(ValidationError);
    });

    it('creates a vendor and publishes vendor.created', async () => {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      expect(vendor.name).toBe('Acme Supplies');
      expect(events.events.map((e) => e.eventType)).toContain('vendor.created');
    });
  });

  describe('updateVendor / archiveVendor', () => {
    it('throws NotFoundError for an unknown vendor', async () => {
      await expect(service.updateVendor('missing', { name: 'X' })).rejects.toThrow(NotFoundError);
      await expect(service.archiveVendor('missing')).rejects.toThrow(NotFoundError);
    });
  });

  describe('createBill', () => {
    async function makeVendor() {
      return service.createVendor({ name: 'Acme Supplies' });
    }

    it('rejects an unknown vendor', async () => {
      await expect(
        service.createBill({
          vendorId: 'missing',
          categoryAccountCode: '6400',
          dueDate: inDays(30),
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects an archived vendor', async () => {
      const vendor = await makeVendor();
      await service.archiveVendor(vendor.id);
      await expect(
        service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          dueDate: inDays(30),
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a bill with no lines', async () => {
      const vendor = await makeVendor();
      await expect(
        service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          dueDate: inDays(30),
          lines: [],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a non-positive line amount', async () => {
      const vendor = await makeVendor();
      await expect(
        service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          dueDate: inDays(30),
          lines: [{ description: 'Supplies', amount: '0.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a dueDate before the billDate', async () => {
      const vendor = await makeVendor();
      const billDate = new Date();
      await expect(
        service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate,
          dueDate: new Date(billDate.getTime() - 24 * 60 * 60 * 1000),
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('computes subtotal with no VAT and publishes bill.created', async () => {
      const vendor = await makeVendor();
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        dueDate: inDays(30),
        lines: [
          { description: 'Hosting', amount: '600.00' },
          { description: 'Domain', amount: '400.00' },
        ],
        createdByFounderId: 'founder-1',
      });

      expect(bill.bill.subtotal.toFixed(2)).toBe('1000.00');
      expect(bill.totalAmount.toFixed(2)).toBe('1000.00'); // no VAT step
      expect(bill.status).toBe('UNPAID');
      expect(bill.bill.billNumber).toMatch(/^BILL-2026-\d{6}$/);
      expect(events.events.map((e) => e.eventType)).toContain('bill.created');
    });

    it('preserves the founder-supplied vendorReferenceNumber', async () => {
      const vendor = await makeVendor();
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        dueDate: inDays(30),
        vendorReferenceNumber: 'VND-INV-99123',
        lines: [{ description: 'Supplies', amount: '100.00' }],
        createdByFounderId: 'founder-1',
      });
      expect(bill.bill.vendorReferenceNumber).toBe('VND-INV-99123');
    });
  });

  describe('recordPayment', () => {
    async function makeBill() {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      return service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        dueDate: inDays(30),
        lines: [{ description: 'Supplies', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });
    }

    it('rejects an unknown bill', async () => {
      await expect(
        service.recordPayment({
          billId: 'missing',
          amount: '100.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects a non-positive amount', async () => {
      const bill = await makeBill();
      await expect(
        service.recordPayment({
          billId: bill.bill.id,
          amount: '0.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a payment that would overpay the bill', async () => {
      const bill = await makeBill();
      await expect(
        service.recordPayment({
          billId: bill.bill.id,
          amount: '2000.00', // bill total is 1000.00, no VAT
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a payment against an archived bill', async () => {
      const bill = await makeBill();
      await service.archiveBill(bill.bill.id);
      await expect(
        service.recordPayment({
          billId: bill.bill.id,
          amount: '100.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('posts Dr Expense / Cr Money (two lines, no VAT) and creates a linked payment in one call', async () => {
      const bill = await makeBill();
      const payment = await service.recordPayment({
        billId: bill.bill.id,
        amount: '1000.00', // full payment
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0] as { entryType: string; lines: unknown[] };
      expect(posted.entryType).toBe('EXPENSE');
      expect(posted.lines).toHaveLength(2); // expense debit, money credit — never VAT

      expect(createdPayments).toHaveLength(1);
      const created = createdPayments[0] as { journalEntryId: string };
      expect(created.journalEntryId).toBe(payment.journalEntryId);
      expect(payment.journalEntryId).toBeTruthy();

      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('vendor.paymentRecorded');
    });

    it('a second payment only needs the remaining outstanding balance', async () => {
      const bill = await makeBill();
      await service.recordPayment({
        billId: bill.bill.id,
        amount: '600.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
      const afterFirst = await service.getBill(bill.bill.id);
      expect(afterFirst.status).toBe('PARTIALLY_PAID');
      expect(afterFirst.outstandingAmount.toFixed(2)).toBe('400.00');

      const secondPayment = await service.recordPayment({
        billId: bill.bill.id,
        amount: '400.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
      expect(secondPayment.amount.toFixed(2)).toBe('400.00');

      const afterSecond = await service.getBill(bill.bill.id);
      expect(afterSecond.status).toBe('PAID');
      expect(afterSecond.outstandingAmount.toFixed(2)).toBe('0.00');
    });
  });

  describe('getVendorDueReport', () => {
    it('aggregates outstanding amounts per vendor and company-wide', async () => {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        dueDate: inDays(30),
        lines: [{ description: 'Supplies', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });

      const report = await service.getVendorDueReport();
      expect(report.companyTotalDue.toFixed(2)).toBe('1000.00');
      expect(report.vendors).toHaveLength(1);
      expect(report.vendors[0]!.totalDue.toFixed(2)).toBe('1000.00');
    });
  });
});
