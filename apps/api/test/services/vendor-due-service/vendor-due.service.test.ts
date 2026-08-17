import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureError, expectUserFacingError } from '../../helpers/assert-error-copy.js';
import { assertBalanced } from '../../helpers/balanced-posting.js';
import { Prisma } from '@prisma/client';
import type {
  AccountRole,
  BillLine,
  MoneyAccount,
  Payment,
  PaymentAllocation,
  Vendor,
  VendorCreditNote,
} from '@prisma/client';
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
  PaymentAllocationWithPayment,
  PaymentWithAllocations,
} from '../../../src/repositories/bill-repository/types.js';
import type { VendorCreditNoteRepository } from '../../../src/repositories/vendor-credit-note-repository/types.js';
import type {
  VendorCreditNoteUnitOfWork,
  VendorCreditNoteWriteContext,
} from '../../../src/repositories/vendor-credit-note-unit-of-work/types.js';
import type {
  BillUnitOfWork,
  BillWriteContext,
} from '../../../src/repositories/bill-unit-of-work/types.js';
import type { PaymentAllocationRepository } from '../../../src/repositories/payment-allocation-repository/types.js';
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
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';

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
 * founder-supplied (never computed), and a payment is an outflow rather
 * than an inflow.
 *
 * The accrual conversion (Phase 3) adds the posting-rule assertions with
 * hand-computed debits and credits (R-06). The one that matters most is
 * negative: paying a supplier posts NO expense line (AC-111) — the expense
 * was recognized when the bill was recorded.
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
      // The COLUMN's defaults, restated by hand. This fake casts
      // `as Vendor`, so TypeScript cannot see a missing field — and a
      // missing `paymentTermDays` is not a harmless undefined: it reaches
      // `computeDueDate` and makes every derived bill due date an Invalid
      // Date, which the fake would report as passing. Prisma supplies these
      // from the column defaults on the real path (20260817160000).
      // Defaults only where the caller supplied nothing — `?? `, not a
      // bare literal. An earlier version of this fake set these AFTER the
      // spread, so it silently discarded every value a test passed in and
      // reported the column default back.
      companyName: data.companyName ?? null,
      phone: data.phone ?? null,
      email: data.email ?? null,
      address: data.address ?? null,
      logoUrl: data.logoUrl ?? null,
      notes: data.notes ?? null,
      notesUpdatedAt: null,
      paymentTermDays: data.paymentTermDays ?? 15,
      creditLimit:
        data.creditLimit === undefined || data.creditLimit === null
          ? null
          : new Prisma.Decimal(data.creditLimit),
      archivedAt: null,
      createdAt: new Date(),
    } as Vendor;
    this.rows.set(row.id, row);
    return row;
  }

  /** Test-only: put a vendor on different terms, so a test can say "this
   * supplier is Net 30" without a write path that does not exist yet. */
  setTerms(id: string, paymentTermDays: number) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, paymentTermDays });
  }
  async findMany(filter: Parameters<VendorRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter((v) => filter.includeArchived || !v.archivedAt);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<VendorRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    // `creditLimit` accepts a string for callers' convenience; the ROW
    // always holds a Decimal or null. Prisma coerces on the real path, so
    // the fake does it here rather than storing a string the service would
    // then compare against a Decimal.
    const { creditLimit: incomingLimit, ...rest } = data;
    const updated: Vendor = {
      ...row,
      ...rest,
      ...(incomingLimit !== undefined
        ? { creditLimit: incomingLimit === null ? null : new Prisma.Decimal(incomingLimit) }
        : {}),
    };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

class FakeBillRepo implements BillRepository {
  rows = new Map<string, BillWithDetails>();
  private seq = 0;
  async create(data: Parameters<BillRepository['create']>[0]): Promise<BillWithDetails> {
    this.seq += 1;
    const lines: BillLine[] = data.lines.map((l) => ({
      id: l.id,
      billId: data.id,
      description: l.description,
      amount: d(String(l.amount)),
    }));
    const row: BillWithDetails = {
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
      journalEntryId: data.journalEntryId ?? null,
      lines,
      payments: [],
      paymentAllocations: [],
      vendorCreditNotes: [],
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
  attachPayment(billId: string, payment: PaymentWithAllocations) {
    this.rows.get(billId)!.payments.push(payment);
  }
  /** Test-only: the FR-82 case where a payment filed against one bill
   * settles another — the allocation arrives at the TARGET bill. */
  attachAllocation(billId: string, allocation: PaymentAllocationWithPayment) {
    this.rows.get(billId)!.paymentAllocations.push(allocation);
  }
  /** FR-87 — mirrors what the real include returns after a note is
   * recorded, so the settlement calculation sees it on the next read. */
  attachVendorCreditNote(billId: string, note: VendorCreditNote) {
    this.rows.get(billId)!.vendorCreditNotes.push(note);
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

// The expense account keeps a code — a founder picks a bill's category by
// code. The money GL account is found by role instead, so its code is
// deliberately not a seeded one.
const EXPENSE_ACCOUNT = makeAccount({
  id: 'account-expense',
  code: '6400',
  name: 'Professional Fees',
  type: 'EXPENSE',
});

const BANK_GL_ACCOUNT = makeAccount({
  id: 'account-bank-gl',
  code: '9401',
  name: 'Bank Account(s)',
  type: 'ASSET',
  systemRole: 'BANK',
});

const PAYABLE_ACCOUNT = makeAccount({
  id: 'account-payable',
  code: '9402',
  name: 'Accounts Payable',
  type: 'LIABILITY',
  systemRole: 'ACCOUNTS_PAYABLE',
});

/** FR-87 — the two contra-expense accounts the vendor credit note
 * resolves. Both roles have existed in the AccountRole enum since the
 * semantic-roles migration with NO account behind them, which is why
 * `resolve()` threw for both until 20260817180000 created them. */
const PURCHASE_RETURNS_ACCOUNT = makeAccount({
  id: 'account-PURCHASE_RETURNS',
  code: '5900',
  name: 'Purchase Returns',
  type: 'EXPENSE',
  systemRole: 'PURCHASE_RETURNS',
});

const PURCHASE_DISCOUNTS_ACCOUNT = makeAccount({
  id: 'account-PURCHASE_DISCOUNTS',
  code: '5910',
  name: 'Purchase Discounts',
  type: 'EXPENSE',
  systemRole: 'PURCHASE_DISCOUNTS',
});

/** One posted entry, reduced to what a posting-rule assertion cares
 * about. Mirrors the Client Due suite's helper of the same name. */
interface PostedEntry {
  entryType: string;
  sourceType?: string;
  sourceId?: string;
  lines: JournalLineInput[];
}

/** Every line's debit and credit as fixed 2dp strings, keyed by account —
 * the shape a hand-computed expectation is written in. */
function linesByAccount(posted: PostedEntry): Record<string, { debit: string; credit: string }> {
  const result: Record<string, { debit: string; credit: string }> = {};
  for (const line of posted.lines) {
    result[line.accountId] = {
      debit: new Prisma.Decimal(line.debit ?? 0).toFixed(2),
      credit: new Prisma.Decimal(line.credit ?? 0).toFixed(2),
    };
  }
  return result;
}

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
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let paymentUow: PaymentUnitOfWork;
  let billUow: BillUnitOfWork;
  let vendorCreditNoteUow: VendorCreditNoteUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: VendorDueServiceImpl;
  let postedInputs: PostedEntry[];
  let createdPayments: unknown[];
  let createdAllocations: { paymentId: string; billId: string; amountApplied: string }[];

  beforeEach(() => {
    vendors = new FakeVendorRepo();
    bills = new FakeBillRepo();
    postedInputs = [];
    createdPayments = [];
    createdAllocations = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(async (code: string) => (code === '6400' ? EXPENSE_ACCOUNT : null)),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      findBySystemRole: vi.fn(),
      findAllWithSystemRole: vi.fn(),
      getByCodeOrThrow: vi.fn(),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      archive: vi.fn(),
      unarchive: vi.fn(),
      findChildren: vi.fn(),
    };

    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        if (role === 'BANK') return BANK_GL_ACCOUNT;
        if (role === 'ACCOUNTS_PAYABLE') return PAYABLE_ACCOUNT;
        if (role === 'PURCHASE_RETURNS') return PURCHASE_RETURNS_ACCOUNT;
        if (role === 'PURCHASE_DISCOUNTS') return PURCHASE_DISCOUNTS_ACCOUNT;
        throw new NotFoundError(`No account is bound to the role ${role}`);
      }),
      // Same shape as `resolve`, but null for an unbound role rather than a
      // throw — see `AccountResolver.tryResolve`. New service tests should use
      // `test/helpers/account-resolver-fake.ts` rather than hand-rolling this.
      tryResolve: vi.fn(async (role: AccountRole) => resolver.resolve(role).catch(() => null)),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(),
      verifyRolesBound: vi.fn(),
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
          sourceType: null,
          sourceId: null,
          isAdjusting: false,
          isClosing: false,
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
        // Attached with an empty `allocations` array — a payment with no
        // allocation rows is exactly the case where its one-to-one
        // `billId` stays authoritative for the whole amount.
        bills.attachPayment(data.billId, { ...row, allocations: [] });
        return row;
      }),
      findByBill: vi.fn(async () => []),
      findById: vi.fn(async () => null),
    };

    const fakePaymentAllocationRepo: PaymentAllocationRepository = {
      create: vi.fn(async (data) => {
        const row: PaymentAllocation = {
          id: data.id,
          paymentId: data.paymentId,
          billId: data.billId,
          amountApplied: d(String(data.amountApplied)),
          createdAt: new Date(),
        };
        createdAllocations.push({
          paymentId: row.paymentId,
          billId: row.billId,
          amountApplied: row.amountApplied.toFixed(2),
        });
        // Mirrors what the real include would return on the next read,
        // INCLUDING the payment: `paidDate` is the allocation's only
        // business date, and an as-at aging report reads it.
        const anchorPayment = [...bills.rows.values()]
          .flatMap((bill) => bill.payments)
          .find((payment) => payment.id === row.paymentId);
        bills.attachAllocation(row.billId, {
          ...row,
          payment: anchorPayment as unknown as Payment,
        });
        for (const bill of bills.rows.values()) {
          for (const payment of bill.payments) {
            if (payment.id === row.paymentId) payment.allocations.push(row);
          }
        }
        return row;
      }),
      findByPayment: vi.fn(async () => []),
      findByBill: vi.fn(async () => []),
    };

    paymentUow = {
      runSerializable: async <T>(fn: (ctx: PaymentWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          paymentRepository: fakePaymentRepo,
          paymentAllocationRepository: fakePaymentAllocationRepo,
        }),
    };

    billUow = {
      runSerializable: async <T>(fn: (ctx: BillWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          billRepository: bills,
        }),
    };

    const fakeVendorCreditNoteRepo: VendorCreditNoteRepository = {
      create: vi.fn(async (data) => {
        const row: VendorCreditNote = {
          id: data.id,
          billId: data.billId,
          noteDate: data.noteDate,
          amount: d(String(data.amount)),
          kind: data.kind,
          reason: data.reason,
          journalEntryId: data.journalEntryId,
          createdByFounderId: data.createdByFounderId,
          createdAt: new Date(),
        };
        // What the real include returns on the next read.
        bills.attachVendorCreditNote(row.billId, row);
        return row;
      }),
      findByBill: vi.fn(async () => []),
      findById: vi.fn(async () => null),
    };

    vendorCreditNoteUow = {
      runSerializable: async <T>(fn: (ctx: VendorCreditNoteWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          vendorCreditNoteRepository: fakeVendorCreditNoteRepo,
        }),
    };

    events = fakeEvents();

    service = new VendorDueServiceImpl(
      vendors,
      bills,
      accounts,
      resolver,
      moneyAccounts,
      journalPosting,
      paymentUow,
      events,
      billUow,
      vendorCreditNoteUow,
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

    // ── THE ACCRUAL POSTING RULE (R-06) ───────────────────────────────
    it('posts Dr Professional Fees 1000.00 / Cr Accounts Payable 1000.00 when the bill is recorded', async () => {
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

      // Hand-computed: 600.00 + 400.00 = 1000.00. No VAT step exists on
      // the payables side, so the payable equals the subtotal exactly.
      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0]!;
      expect(posted.entryType).toBe('EXPENSE');
      expect(posted.sourceType).toBe('BILL');
      expect(posted.sourceId).toBe(bill.bill.id);

      const byAccount = linesByAccount(posted);
      expect(byAccount[EXPENSE_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[PAYABLE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(posted.lines).toHaveLength(2);
      // Nothing touches a money location — no cash has left yet, which is
      // the entire point of recognizing the expense here.
      expect(posted.lines.every((line) => line.moneyAccountId === undefined)).toBe(true);

      // The bill is no longer a subledger record that never touched the
      // ledger (AUD-03/C-05, payables half).
      expect(bill.bill.journalEntryId).toBeTruthy();
      expect(events.events.map((e) => e.eventType)).toContain('journal.posted');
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

    // ── THE RULE THAT REVERSES PREVIOUS BEHAVIOUR ─────────────────────
    it('posts Dr Accounts Payable 1000.00 / Cr Money 1000.00 — and NO expense at all', async () => {
      const bill = await makeBill();
      const payment = await service.recordPayment({
        billId: bill.bill.id,
        amount: '1000.00', // full payment
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      // Two entries exist now: the bill's recording at [0], this payment
      // at [1]. The payment's entry is the one under test.
      expect(postedInputs).toHaveLength(2);
      const posted = postedInputs[1]!;
      expect(posted.entryType).toBe('TRANSFER');
      expect(posted.sourceType).toBe('PAYMENT');
      expect(posted.sourceId).toBe(payment.id);

      // Hand-computed: 1000.00 owed, 1000.00 paid. The payable falls
      // 1000.00, cash falls 1000.00, and nothing else moves.
      const byAccount = linesByAccount(posted);
      expect(byAccount[PAYABLE_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[BANK_GL_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(posted.lines).toHaveLength(2);

      // AC-111, stated as an assertion: paying a supplier is not a new
      // cost. Debiting the expense again here would report the same
      // 1000.00 twice.
      expect(byAccount[EXPENSE_ACCOUNT.id]).toBeUndefined();

      // The money line still names the specific Money Location, which is
      // what Trigger 3's BR-19 floor keys off — an outflow can still be
      // rejected for insufficient funds, exactly as before.
      expect(posted.lines[1]!.moneyAccountId).toBe(MONEY_ACCOUNT.id);

      expect(createdPayments).toHaveLength(1);
      const created = createdPayments[0] as { journalEntryId: string };
      expect(created.journalEntryId).toBe(payment.journalEntryId);
      expect(payment.journalEntryId).toBeTruthy();

      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('vendor.paymentRecorded');
    });

    it('writes no allocation rows for an ordinary single-bill payment', async () => {
      const bill = await makeBill();
      await service.recordPayment({
        billId: bill.bill.id,
        amount: '400.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      // Nothing pre-existing needs migrating: with no allocation rows the
      // one-to-one `Payment.billId` stays authoritative.
      expect(createdAllocations).toHaveLength(0);
      const after = await service.getBill(bill.bill.id);
      expect(after.totalPaid.toFixed(2)).toBe('400.00');
      expect(after.outstandingAmount.toFixed(2)).toBe('600.00');
    });

    it('settles two bills from one payment, debiting AP once for the whole amount (FR-82)', async () => {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      const first = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        dueDate: inDays(30),
        lines: [{ description: 'Hosting', amount: '400.00' }],
        createdByFounderId: 'founder-1',
      });
      const second = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        dueDate: inDays(30),
        lines: [{ description: 'Domain', amount: '600.00' }],
        createdByFounderId: 'founder-1',
      });

      await service.recordPayment({
        billId: first.bill.id,
        amount: '1000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
        allocations: [
          { billId: first.bill.id, amount: '400.00' },
          { billId: second.bill.id, amount: '600.00' },
        ],
      });

      // Hand-computed: 400.00 + 600.00 = 1000.00 paid. Accounts Payable is
      // a single account, so the split lives in the allocation rows rather
      // than in extra journal lines.
      const posted = postedInputs[2]!;
      const byAccount = linesByAccount(posted);
      expect(byAccount[PAYABLE_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[BANK_GL_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(posted.lines).toHaveLength(2);

      expect(createdAllocations.map((a) => [a.billId, a.amountApplied])).toEqual([
        [first.bill.id, '400.00'],
        [second.bill.id, '600.00'],
      ]);
      expect((await service.getBill(first.bill.id)).outstandingAmount.toFixed(2)).toBe('0.00');
      expect((await service.getBill(second.bill.id)).outstandingAmount.toFixed(2)).toBe('0.00');
    });

    it('rejects allocations that do not sum to the payment amount', async () => {
      const bill = await makeBill();
      const error = await captureError(
        service.recordPayment({
          billId: bill.bill.id,
          amount: '1000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
          allocations: [{ billId: bill.bill.id, amount: '900.00' }],
        }),
      );

      // The three figures the user needs in order to fix it: what they
      // shared out, what they actually paid, and the gap — the last stated
      // as a positive amount with the direction in words, never "-৳ 100".
      // Asserting the facts rather than the phrasing keeps this test from
      // breaking on the next copy pass.
      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['৳ 900', '৳ 1,000', '৳ 100'],
      });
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

  /**
   * FR-87 — the vendor credit note. The payables side had nothing that
   * reduced a debt without paying it, so a vendor crediting returned goods
   * left the bill fully owed and the only way to clear it was to pay money
   * that was not owed.
   */
  /**
   * FR-80 parity and FR-70 terms — the columns landed in
   * 20260817160000 and nothing could set them until now.
   */
  describe('vendor profile fields', () => {
    it('accepts every field a Client accepts (FR-80)', async () => {
      const vendor = await service.createVendor({
        name: 'Acme Supplies',
        contactInfo: 'Ask for Rina',
        companyName: 'Acme Supplies Ltd',
        phone: '+8801700000000',
        email: 'rina@acme.example',
        address: '12 Gulshan Ave, Dhaka',
        logoUrl: 'https://example.test/acme.png',
        notes: 'Delivers Tuesdays',
      });

      expect(vendor.companyName).toBe('Acme Supplies Ltd');
      expect(vendor.phone).toBe('+8801700000000');
      expect(vendor.email).toBe('rina@acme.example');
      expect(vendor.address).toBe('12 Gulshan Ave, Dhaka');
      expect(vendor.logoUrl).toBe('https://example.test/acme.png');
      expect(vendor.notes).toBe('Delivers Tuesdays');
      // The pre-parity free-text field is kept, not migrated away.
      expect(vendor.contactInfo).toBe('Ask for Rina');
    });

    it('defaults terms to 15 and leaves the credit limit unagreed', async () => {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      expect(vendor.paymentTermDays).toBe(15);
      // NULL, not zero. "No limit agreed" and "cash only" are different
      // commercial facts.
      expect(vendor.creditLimit).toBeNull();
    });

    it('accepts terms and a credit limit at creation', async () => {
      const vendor = await service.createVendor({
        name: 'Acme Supplies',
        paymentTermDays: 30,
        creditLimit: '50000.00',
      });
      expect(vendor.paymentTermDays).toBe(30);
      expect(vendor.creditLimit?.toFixed(2)).toBe('50000.00');
    });

    it('stamps notesUpdatedAt only when the update touches notes', async () => {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      expect(vendor.notesUpdatedAt).toBeNull();

      const renamed = await service.updateVendor(vendor.id, { name: 'Acme Supplies Ltd' });
      expect(renamed.notesUpdatedAt).toBeNull();

      const noted = await service.updateVendor(vendor.id, { notes: 'Moved warehouse' });
      expect(noted.notesUpdatedAt).toBeInstanceOf(Date);
    });

    it('clears a credit limit with null, and leaves it alone when omitted', async () => {
      // The distinction the whole `normaliseCreditLimit` helper exists for:
      // `null` is an instruction ("no limit agreed"), `undefined` is the
      // absence of one ("do not touch it").
      const vendor = await service.createVendor({
        name: 'Acme Supplies',
        creditLimit: '50000.00',
      });

      const untouched = await service.updateVendor(vendor.id, { phone: '+8801711111111' });
      expect(untouched.creditLimit?.toFixed(2)).toBe('50000.00');

      const cleared = await service.updateVendor(vendor.id, { creditLimit: null });
      expect(cleared.creditLimit).toBeNull();
    });
  });

  describe('recordVendorCreditNote', () => {
    async function billedVendor(amount: string) {
      const vendor = await service.createVendor({ name: 'Acme Supplies' });
      const bill = await service.createBill({
        vendorId: vendor.id,
        categoryAccountCode: '6400',
        billDate: new Date('2026-06-01T00:00:00.000Z'),
        dueDate: new Date('2026-06-16T00:00:00.000Z'),
        lines: [{ description: 'Supplies', amount }],
        createdByFounderId: 'founder-1',
      });
      return { vendor, bill };
    }

    it('posts debit Accounts Payable / credit Purchase Returns, and nothing else', async () => {
      // Hand-computed: billed ৳1,000.00, ৳200.00 of goods returned.
      //
      //   Accounts Payable   DEBIT   200.00
      //   Purchase Returns           CREDIT  200.00
      //
      // No money location, and the original expense account untouched.
      const { bill } = await billedVendor('1000.00');
      postedInputs.length = 0;

      await service.recordVendorCreditNote({
        billId: bill.bill.id,
        amount: '200.00',
        kind: 'PURCHASE_RETURN',
        reason: 'Two boxes returned, damaged in transit',
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0]!;
      expect(posted.lines).toEqual([
        { accountId: PAYABLE_ACCOUNT.id, debit: d('200.00') },
        { accountId: PURCHASE_RETURNS_ACCOUNT.id, credit: d('200.00') },
      ]);
      assertBalanced(posted.lines);
      expect(posted.entryType).toBe('EXPENSE');
      expect(posted.sourceType).toBe('VENDOR_CREDIT_NOTE');
      // The rule the whole posting exists for.
      expect(posted.lines.map((line) => line.accountId)).not.toContain(EXPENSE_ACCOUNT.id);
      expect(posted.lines.every((line) => line.moneyAccountId === undefined)).toBe(true);
    });

    it('routes a discount to Purchase Discounts instead', async () => {
      const { bill } = await billedVendor('1000.00');
      postedInputs.length = 0;

      await service.recordVendorCreditNote({
        billId: bill.bill.id,
        amount: '50.00',
        kind: 'PURCHASE_DISCOUNT',
        reason: 'Settlement discount agreed on the phone',
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs[0]!.lines).toEqual([
        { accountId: PAYABLE_ACCOUNT.id, debit: d('50.00') },
        { accountId: PURCHASE_DISCOUNTS_ACCOUNT.id, credit: d('50.00') },
      ]);
    });

    it('reduces what is owed, without counting as paid', async () => {
      // Billed ৳1,000.00, credited ৳200.00. The bill now owes ৳800.00 and
      // ৳0.00 has been PAID — a credited bill was never paid, it stopped
      // being owed. Reporting it as paid would inflate cash spent.
      const { bill } = await billedVendor('1000.00');

      await service.recordVendorCreditNote({
        billId: bill.bill.id,
        amount: '200.00',
        kind: 'PURCHASE_RETURN',
        reason: 'Returned',
        createdByFounderId: 'founder-1',
      });

      const after = await service.getBill(bill.bill.id);
      expect(after.totalAmount.toFixed(2)).toBe('800.00');
      expect(after.outstandingAmount.toFixed(2)).toBe('800.00');
      expect(after.totalPaid.toFixed(2)).toBe('0.00');
      expect(after.status).toBe('UNPAID');
    });

    it('a credit for the full balance settles the bill without any money moving', async () => {
      const { bill } = await billedVendor('1000.00');

      await service.recordVendorCreditNote({
        billId: bill.bill.id,
        amount: '1000.00',
        kind: 'PURCHASE_RETURN',
        reason: 'Whole order returned',
        createdByFounderId: 'founder-1',
      });

      const after = await service.getBill(bill.bill.id);
      expect(after.outstandingAmount.toFixed(2)).toBe('0.00');
      expect(after.totalPaid.toFixed(2)).toBe('0.00');
      expect(after.status).toBe('PAID');
    });

    it('refuses a credit larger than what is still owed', async () => {
      const { bill } = await billedVendor('1000.00');
      const error = await captureError(
        service.recordVendorCreditNote({
          billId: bill.bill.id,
          amount: '1500.00',
          kind: 'PURCHASE_RETURN',
          reason: 'Too much',
          createdByFounderId: 'founder-1',
        }),
      );
      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['৳ 1,500', '৳ 1,000'],
      });
    });

    it('refuses a blank reason — a reduction with none stated reads as a mistake', async () => {
      const { bill } = await billedVendor('1000.00');
      const error = await captureError(
        service.recordVendorCreditNote({
          billId: bill.bill.id,
          amount: '100.00',
          kind: 'PURCHASE_RETURN',
          // Whitespace, not absence: the route schema stops an absent
          // field, the service stops this.
          reason: '   ',
          createdByFounderId: 'founder-1',
        }),
      );
      expectUserFacingError(error, { code: 'VALIDATION_ERROR', mentions: ['reason'] });
    });

    it('refuses a non-positive amount', async () => {
      const { bill } = await billedVendor('1000.00');
      for (const amount of ['0.00', '-5.00']) {
        const error = await captureError(
          service.recordVendorCreditNote({
            billId: bill.bill.id,
            amount,
            kind: 'PURCHASE_RETURN',
            reason: 'Nonsense',
            createdByFounderId: 'founder-1',
          }),
        );
        expectUserFacingError(error, { code: 'VALIDATION_ERROR' });
      }
    });

    it('refuses an unknown bill', async () => {
      await expect(
        service.recordVendorCreditNote({
          billId: 'missing',
          amount: '100.00',
          kind: 'PURCHASE_RETURN',
          reason: 'Nope',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('stores the note with its reason and its entry', async () => {
      const { bill } = await billedVendor('1000.00');
      const note = await service.recordVendorCreditNote({
        billId: bill.bill.id,
        amount: '200.00',
        kind: 'PURCHASE_RETURN',
        reason: 'Two boxes returned, damaged in transit',
        noteDate: new Date('2026-06-10T00:00:00.000Z'),
        createdByFounderId: 'founder-1',
      });

      expect(note.amount.toFixed(2)).toBe('200.00');
      expect(note.kind).toBe('PURCHASE_RETURN');
      expect(note.reason).toBe('Two boxes returned, damaged in transit');
      expect(note.noteDate.toISOString()).toBe('2026-06-10T00:00:00.000Z');
      // Mandatory and unique — the row and its entry commit together.
      expect(note.journalEntryId).toBeTruthy();
    });

    it('is excluded from an as-at report dated before the note (DU-02)', async () => {
      // The note is dated 15 July; a report as at 30 June must still show
      // the whole ৳1,000.00 owed, because on that day it was.
      const { bill } = await billedVendor('1000.00');
      await service.recordVendorCreditNote({
        billId: bill.bill.id,
        amount: '200.00',
        kind: 'PURCHASE_RETURN',
        reason: 'Returned in July',
        noteDate: new Date('2026-07-15T00:00:00.000Z'),
        createdByFounderId: 'founder-1',
      });

      const atJune30 = await service.getVendorDueReport(new Date('2026-06-30T00:00:00.000Z'));
      expect(atJune30.companyTotalDue.toFixed(2)).toBe('1000.00');

      const today = await service.getVendorDueReport(new Date());
      expect(today.companyTotalDue.toFixed(2)).toBe('800.00');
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

    /**
     * FR-70 — a bill's due date, which SUPERSEDES founder decision
     * 2026-07-23 ("Bills use a founder-supplied due date. Do not assume a
     * default payment term.").
     *
     * Both halves are tested because both are the decision. Deriving always
     * would refuse a due date the vendor printed on the bill in the
     * founder's hand; deriving never is the daily typing FR-70 removes.
     */
    describe('due date (FR-70, superseding the 2026-07-23 rule)', () => {
      const BILL_DATE = new Date('2026-06-01T00:00:00.000Z');

      it('takes a supplied due date verbatim, exactly as before', async () => {
        // The old rule's behaviour, preserved. A vendor's printed date of
        // 20 June is neither 15 nor 30 days out — it is simply what the
        // bill says, and it survives untouched.
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        const bill = await service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate: BILL_DATE,
          dueDate: new Date('2026-06-20T00:00:00.000Z'),
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        });

        expect(bill.bill.dueDate.toISOString()).toBe('2026-06-20T00:00:00.000Z');
      });

      it("derives from the vendor's terms when none is supplied", async () => {
        // Net 30 vendor billed 1 June → due 1 July. Hand-computed: June has
        // 30 days, so thirty days after the 1st is the 1st of July.
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        vendors.setTerms(vendor.id, 30);

        const bill = await service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate: BILL_DATE,
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        });

        expect(bill.bill.dueDate.toISOString()).toBe('2026-07-01T00:00:00.000Z');
      });

      it('falls back to the column default for a vendor nobody has configured', async () => {
        // 1 June + 15 = 16 June.
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        const bill = await service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate: BILL_DATE,
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        });

        expect(bill.bill.dueDate.toISOString()).toBe('2026-06-16T00:00:00.000Z');
      });

      it('still refuses a supplied due date before the bill date', async () => {
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        await expect(
          service.createBill({
            vendorId: vendor.id,
            categoryAccountCode: '6400',
            billDate: BILL_DATE,
            dueDate: new Date('2026-05-01T00:00:00.000Z'),
            lines: [{ description: 'Supplies', amount: '100.00' }],
            createdByFounderId: 'founder-1',
          }),
        ).rejects.toThrow(ValidationError);
      });

      it('cannot produce a derived date before the bill date, at any terms', async () => {
        // A derived date is billDate + a term the database constrains to be
        // >= 0, so the check above is unreachable from this path. Zero terms
        // is the boundary: due on receipt, the same day, never earlier.
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        vendors.setTerms(vendor.id, 0);

        const bill = await service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate: BILL_DATE,
          lines: [{ description: 'Supplies', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        });

        expect(bill.bill.dueDate.toISOString()).toBe(BILL_DATE.toISOString());
      });
    });

    /**
     * DU-02 — the as-at report, payables side. Mirror of the receivables
     * tests; the flattering-direction error here is understating what the
     * business OWED at period end by whatever it has paid since.
     */
    describe('as at a past date (DU-02)', () => {
      // Past relative to the real clock, for the reason the receivables
      // twin spells out: several assertions compare as-at against "today".
      const BILL_DATE = new Date('2026-06-01T00:00:00.000Z');
      const DUE = new Date('2026-06-16T00:00:00.000Z');
      const PERIOD_END = new Date('2026-06-30T00:00:00.000Z');
      const AFTER_PERIOD_END = new Date('2026-07-15T00:00:00.000Z');

      async function billedVendor(amount: string) {
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        const bill = await service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate: BILL_DATE,
          dueDate: DUE,
          lines: [{ description: 'Supplies', amount }],
          createdByFounderId: 'founder-1',
        });
        return { vendor, bill };
      }

      it('still shows a bill paid AFTER the as-at date as outstanding', async () => {
        // ৳1,000 billed 1 June, paid in full 15 July.
        //   as at 30 June → ৳1,000 owed
        //   today         → ৳0 owed
        const { bill } = await billedVendor('1000.00');
        bills.attachPayment(bill.bill.id, {
          id: generateId(),
          billId: bill.bill.id,
          amount: d('1000.00'),
          moneyAccountId: 'ma-1',
          paidDate: AFTER_PERIOD_END,
          journalEntryId: 'je-1',
          createdByFounderId: 'founder-1',
          createdAt: new Date(),
          allocations: [],
        });

        const atPeriodEnd = await service.getVendorDueReport(PERIOD_END);
        expect(atPeriodEnd.companyTotalDue.toFixed(2)).toBe('1000.00');
        expect(atPeriodEnd.vendors[0]!.bills[0]!.totalPaid.toFixed(2)).toBe('0.00');
        expect(atPeriodEnd.vendors[0]!.bills[0]!.status).toBe('UNPAID');

        const today = await service.getVendorDueReport(new Date());
        expect(today.companyTotalDue.toFixed(2)).toBe('0.00');
        expect(today.vendors[0]!.bills[0]!.status).toBe('PAID');
      });

      it('counts a payment made ON the as-at date', async () => {
        const { bill } = await billedVendor('1000.00');
        bills.attachPayment(bill.bill.id, {
          id: generateId(),
          billId: bill.bill.id,
          amount: d('250.00'),
          moneyAccountId: 'ma-1',
          paidDate: PERIOD_END,
          journalEntryId: 'je-1',
          createdByFounderId: 'founder-1',
          createdAt: new Date(),
          allocations: [],
        });

        // 1,000.00 billed less 250.00 paid = 750.00 still owed.
        const report = await service.getVendorDueReport(PERIOD_END);
        expect(report.companyTotalDue.toFixed(2)).toBe('750.00');
        expect(report.vendors[0]!.bills[0]!.status).toBe('PARTIALLY_PAID');
      });

      it('excludes a bill DATED after the as-at date entirely', async () => {
        const vendor = await service.createVendor({ name: 'Acme Supplies' });
        await service.createBill({
          vendorId: vendor.id,
          categoryAccountCode: '6400',
          billDate: AFTER_PERIOD_END,
          dueDate: new Date('2026-07-30T00:00:00.000Z'),
          lines: [{ description: 'Supplies', amount: '500.00' }],
          createdByFounderId: 'founder-1',
        });

        const atPeriodEnd = await service.getVendorDueReport(PERIOD_END);
        expect(atPeriodEnd.companyTotalDue.toFixed(2)).toBe('0.00');
        expect(atPeriodEnd.vendors[0]!.bills).toHaveLength(0);

        const today = await service.getVendorDueReport(new Date());
        expect(today.companyTotalDue.toFixed(2)).toBe('500.00');
      });

      it('ages the bill by its own due date', async () => {
        // Due 16 June, as at 30 June — 14 days overdue, the 1-30 bucket.
        await billedVendor('1000.00');

        const report = await service.getVendorDueReport(PERIOD_END);
        const oneToThirty = report.aging.find((bucket) => bucket.label === '1-30');
        expect(oneToThirty!.amount.toFixed(2)).toBe('1000.00');
        expect(report.overdueTotal.toFixed(2)).toBe('1000.00');
      });

      it('defaults to now, so every existing caller is unchanged', async () => {
        const { bill } = await billedVendor('1000.00');
        bills.attachPayment(bill.bill.id, {
          id: generateId(),
          billId: bill.bill.id,
          amount: d('1000.00'),
          moneyAccountId: 'ma-1',
          paidDate: AFTER_PERIOD_END,
          journalEntryId: 'je-1',
          createdByFounderId: 'founder-1',
          createdAt: new Date(),
          allocations: [],
        });

        expect((await service.getVendorDueReport()).companyTotalDue.toFixed(2)).toBe('0.00');
      });
    });
  });
});
