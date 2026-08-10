import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Account, Client, Invoice, InvoiceLine, MoneyAccount, Receipt } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { ClientDueServiceImpl } from '../../../src/services/client-due-service/client-due.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { ClientRepository } from '../../../src/repositories/client-repository/types.js';
import type { Deal } from '@prisma/client';
import type { DealRepository } from '../../../src/repositories/deal-repository/types.js';
import type {
  InvoiceRepository,
  InvoiceWithReceipts,
} from '../../../src/repositories/invoice-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  ReceiptUnitOfWork,
  ReceiptWriteContext,
} from '../../../src/repositories/receipt-unit-of-work/types.js';
import type { ReceiptRepository } from '../../../src/repositories/receipt-repository/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
} from '../../../src/services/journal-posting/types.js';

/**
 * Service-level orchestration rules NOT already covered by
 * due-calculation.test.ts (pure VAT/aging/split math): validation guards,
 * NotFoundError paths, and — the highest-risk behavior founder decision
 * 2026-07-23 specifically called for — that recordReceipt calls
 * JournalPostingService.postWithinTransaction and ReceiptRepository.create
 * inside the SAME ReceiptUnitOfWork transaction, never as two separate
 * calls. Every ledger-writing dependency is a hand-written fake here —
 * this suite proves the SERVICE calls them correctly, never that the
 * ledger itself is correct.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

class FakeClientRepo implements ClientRepository {
  rows = new Map<string, Client>();
  async create(data: Parameters<ClientRepository['create']>[0]) {
    const row = {
      ...data,
      contactInfo: data.contactInfo ?? null,
      archivedAt: null,
      createdAt: new Date(),
    } as Client;
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<ClientRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter((c) => filter.includeArchived || !c.archivedAt);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<ClientRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const updated = { ...row, ...data };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
  async search(query: string) {
    const q = query.toLowerCase();
    return [...this.rows.values()].filter(
      (c) =>
        !c.archivedAt &&
        (c.id === query ||
          c.name.toLowerCase().includes(q) ||
          (c.companyName ?? '').toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q)),
    );
  }
}

class FakeDealRepo implements DealRepository {
  rows = new Map<string, Deal>();
  async create(data: Parameters<DealRepository['create']>[0]) {
    const row = {
      ...data,
      description: data.description ?? null,
      expectedDeliveryDate: data.expectedDeliveryDate ?? null,
      paymentTerms: data.paymentTerms ?? null,
      deliverables: data.deliverables ?? null,
      includedFeatures: data.includedFeatures ?? null,
      notes: data.notes ?? null,
      totalValue: d(String(data.totalValue)),
      status: 'DRAFT',
      completedAt: null,
      archivedAt: null,
      createdAt: new Date(),
    } as Deal;
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<DealRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter(
      (deal) =>
        (filter.includeArchived || !deal.archivedAt) &&
        (!filter.clientId || deal.clientId === filter.clientId) &&
        (!filter.status || deal.status === filter.status),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<DealRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const { totalValue, ...rest } = data;
    const updated: Deal = {
      ...row,
      ...rest,
      totalValue: totalValue !== undefined ? d(String(totalValue)) : row.totalValue,
    };
    this.rows.set(id, updated);
    return updated;
  }
  async markCompleted(id: string) {
    const row = this.rows.get(id)!;
    const updated = { ...row, status: 'COMPLETED' as const, completedAt: new Date() };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

class FakeInvoiceRepo implements InvoiceRepository {
  rows = new Map<string, Invoice & { lines: InvoiceLine[]; receipts: Receipt[] }>();
  private seq = 0;
  async create(data: Parameters<InvoiceRepository['create']>[0]) {
    this.seq += 1;
    const lines: InvoiceLine[] = data.lines.map((l) => ({
      id: l.id,
      invoiceId: data.id,
      description: l.description,
      quantity: l.quantity ? d(String(l.quantity)) : null,
      unitPrice: l.unitPrice ? d(String(l.unitPrice)) : null,
      amount: d(String(l.amount)),
    }));
    const row = {
      id: data.id,
      clientId: data.clientId,
      dealId: data.dealId ?? null,
      invoiceNumber: `INV-2026-${String(this.seq).padStart(6, '0')}`,
      issueDate: data.issueDate,
      dueDate: data.dueDate,
      revenueAccountId: data.revenueAccountId,
      subtotal: d(String(data.subtotal)),
      vatExempt: data.vatExempt,
      vatExemptReason: data.vatExemptReason ?? null,
      vatAmount: d(String(data.vatAmount)),
      createdByFounderId: data.createdByFounderId,
      archivedAt: null,
      createdAt: new Date(),
      lines,
      receipts: [] as Receipt[],
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(
    filter: Parameters<InvoiceRepository['findMany']>[0] = {},
  ): Promise<InvoiceWithReceipts[]> {
    return [...this.rows.values()].filter(
      (i) =>
        (filter.includeArchived || !i.archivedAt) &&
        (!filter.clientId || i.clientId === filter.clientId),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
  /** Test-only helper: attach a receipt directly to an in-memory invoice,
   * bypassing recordReceipt's own transaction (used to set up
   * already-partially-paid fixtures). */
  attachReceipt(invoiceId: string, receipt: Receipt) {
    const row = this.rows.get(invoiceId)!;
    row.receipts.push(receipt);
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

const REVENUE_ACCOUNT: Account = {
  id: 'account-revenue',
  code: '4100',
  name: 'Project Revenue',
  type: 'REVENUE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const VAT_PAYABLE_ACCOUNT: Account = {
  id: 'account-vat-payable',
  code: '2300',
  name: 'VAT Payable',
  type: 'LIABILITY',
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

describe('ClientDueServiceImpl', () => {
  let clients: FakeClientRepo;
  let deals: FakeDealRepo;
  let invoices: FakeInvoiceRepo;
  let accounts: AccountRepository;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let receiptUow: ReceiptUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: ClientDueServiceImpl;
  let postedInputs: unknown[];
  let createdReceipts: unknown[];

  beforeEach(() => {
    clients = new FakeClientRepo();
    deals = new FakeDealRepo();
    invoices = new FakeInvoiceRepo();
    postedInputs = [];
    createdReceipts = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(async (code: string) =>
        code === '4100' ? REVENUE_ACCOUNT : code === '1100' ? BANK_GL_ACCOUNT : null,
      ),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      getByCodeOrThrow: vi.fn(async (code: string) => {
        if (code === '2300') return VAT_PAYABLE_ACCOUNT;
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

    const fakeReceiptRepo: ReceiptRepository = {
      create: vi.fn(async (data) => {
        createdReceipts.push(data);
        const row: Receipt = {
          id: data.id,
          invoiceId: data.invoiceId,
          amount: d(String(data.amount)),
          moneyAccountId: data.moneyAccountId,
          receivedDate: data.receivedDate,
          method: data.method ?? null,
          note: data.note ?? null,
          journalEntryId: data.journalEntryId,
          createdByFounderId: data.createdByFounderId,
          createdAt: new Date(),
        };
        invoices.attachReceipt(data.invoiceId, row);
        return row;
      }),
      findByInvoice: vi.fn(async () => []),
      findById: vi.fn(async () => null),
    };

    receiptUow = {
      runSerializable: async <T>(fn: (ctx: ReceiptWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          receiptRepository: fakeReceiptRepo,
        }),
    };

    events = fakeEvents();

    service = new ClientDueServiceImpl(
      clients,
      invoices,
      accounts,
      moneyAccounts,
      journalPosting,
      receiptUow,
      events,
      deals,
    );
  });

  describe('createClient', () => {
    it('rejects a blank name', async () => {
      await expect(service.createClient({ name: '   ' })).rejects.toThrow(ValidationError);
    });

    it('creates a client and publishes client.created', async () => {
      const client = await service.createClient({ name: 'Acme Corp' });
      expect(client.name).toBe('Acme Corp');
      expect(events.events.map((e) => e.eventType)).toContain('client.created');
    });
  });

  describe('updateClient / archiveClient', () => {
    it('throws NotFoundError for an unknown client', async () => {
      await expect(service.updateClient('missing', { name: 'X' })).rejects.toThrow(NotFoundError);
      await expect(service.archiveClient('missing')).rejects.toThrow(NotFoundError);
    });
  });

  describe('createInvoice', () => {
    async function makeClient() {
      return service.createClient({ name: 'Acme Corp' });
    }

    async function makeClientAndDeal() {
      const client = await makeClient();
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Website Rebuild',
        totalValue: d('1000.00'),
        startDate: new Date(),
        createdByFounderId: 'founder-1',
      });
      return { client, deal };
    }

    it('rejects an unknown client', async () => {
      await expect(
        service.createInvoice({
          clientId: 'missing',
          dealId: 'missing',
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [{ description: 'Work', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects an archived client', async () => {
      const { client, deal } = await makeClientAndDeal();
      await service.archiveClient(client.id);
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [{ description: 'Work', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects an unknown Deal', async () => {
      const client = await makeClient();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: 'missing',
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [{ description: 'Work', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects a Deal that belongs to a different client', async () => {
      const { deal } = await makeClientAndDeal();
      const otherClient = await makeClient();
      await expect(
        service.createInvoice({
          clientId: otherClient.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [{ description: 'Work', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects an invoice with no lines', async () => {
      const { client, deal } = await makeClientAndDeal();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a non-positive line amount', async () => {
      const { client, deal } = await makeClientAndDeal();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [{ description: 'Work', amount: '0.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a line whose amount does not equal quantity * unit price', async () => {
      const { client, deal } = await makeClientAndDeal();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          lines: [{ description: 'Work', quantity: '2', unitPrice: '50.00', amount: '999.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects vatExempt with no reason (BR-15)', async () => {
      const { client, deal } = await makeClientAndDeal();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: true,
          lines: [{ description: 'Work', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('computes subtotal/VAT correctly and publishes invoice.created', async () => {
      const { client, deal } = await makeClientAndDeal();
      const invoice = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        lines: [
          { description: 'Design', quantity: '2', unitPrice: '300.00', amount: '600.00' },
          { description: 'Development', amount: '400.00' },
        ],
        createdByFounderId: 'founder-1',
      });

      expect(invoice.invoice.subtotal.toFixed(2)).toBe('1000.00');
      expect(invoice.invoice.vatAmount.toFixed(2)).toBe('50.00');
      expect(invoice.totalAmount.toFixed(2)).toBe('1050.00');
      expect(invoice.status).toBe('UNPAID');
      expect(invoice.invoice.dealId).toBe(deal.id);
      expect(events.events.map((e) => e.eventType)).toContain('invoice.created');
    });

    it('accepts vatExempt with a reason and posts zero VAT', async () => {
      const { client, deal } = await makeClientAndDeal();
      const invoice = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '500.00' }],
        createdByFounderId: 'founder-1',
      });
      expect(invoice.invoice.vatAmount.toFixed(2)).toBe('0.00');
      expect(invoice.totalAmount.toFixed(2)).toBe('500.00');
    });
  });

  describe('recordReceipt', () => {
    async function makeInvoice(vatExempt = false) {
      const client = await service.createClient({ name: 'Acme Corp' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Website Rebuild',
        totalValue: d('1000.00'),
        startDate: new Date(),
        createdByFounderId: 'founder-1',
      });
      return service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt,
        vatExemptReason: vatExempt ? 'Export of services' : undefined,
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });
    }

    it('rejects an unknown invoice', async () => {
      await expect(
        service.recordReceipt({
          invoiceId: 'missing',
          amount: '100.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects a non-positive amount', async () => {
      const invoice = await makeInvoice();
      await expect(
        service.recordReceipt({
          invoiceId: invoice.invoice.id,
          amount: '0.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a receipt that would overpay the invoice', async () => {
      const invoice = await makeInvoice();
      await expect(
        service.recordReceipt({
          invoiceId: invoice.invoice.id,
          amount: '2000.00', // invoice total is 1050.00
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a receipt against an archived invoice', async () => {
      const invoice = await makeInvoice();
      await service.archiveInvoice(invoice.invoice.id);
      await expect(
        service.recordReceipt({
          invoiceId: invoice.invoice.id,
          amount: '100.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('posts Dr Money / Cr Revenue / Cr VAT Payable and creates a linked receipt in one call', async () => {
      const invoice = await makeInvoice();
      const receipt = await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '1050.00', // full payment
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0] as { entryType: string; lines: unknown[] };
      expect(posted.entryType).toBe('REVENUE');
      expect(posted.lines).toHaveLength(3); // money debit, revenue credit, VAT credit

      expect(createdReceipts).toHaveLength(1);
      const created = createdReceipts[0] as { journalEntryId: string };
      expect(created.journalEntryId).toBe(receipt.journalEntryId);
      expect(receipt.journalEntryId).toBeTruthy();

      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('client.receiptRecorded');
    });

    it('posts only two lines (no VAT Payable line) for a VAT-exempt invoice', async () => {
      const invoice = await makeInvoice(true);
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '1000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      const posted = postedInputs[0] as { lines: unknown[] };
      expect(posted.lines).toHaveLength(2);
    });

    it('a second receipt only needs the remaining outstanding balance', async () => {
      const invoice = await makeInvoice();
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '600.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
      const afterFirst = await service.getInvoice(invoice.invoice.id);
      expect(afterFirst.status).toBe('PARTIALLY_PAID');
      expect(afterFirst.outstandingAmount.toFixed(2)).toBe('450.00');

      const secondReceipt = await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '450.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
      expect(secondReceipt.amount.toFixed(2)).toBe('450.00');

      const afterSecond = await service.getInvoice(invoice.invoice.id);
      expect(afterSecond.status).toBe('PAID');
      expect(afterSecond.outstandingAmount.toFixed(2)).toBe('0.00');
    });
  });

  describe('getClientDueReport', () => {
    it('aggregates outstanding amounts per client and company-wide', async () => {
      const client = await service.createClient({ name: 'Acme Corp' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Website Rebuild',
        totalValue: d('1000.00'),
        startDate: new Date(),
        createdByFounderId: 'founder-1',
      });
      await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });

      const report = await service.getClientDueReport();
      expect(report.companyTotalDue.toFixed(2)).toBe('1000.00');
      expect(report.clients).toHaveLength(1);
      expect(report.clients[0]!.totalDue.toFixed(2)).toBe('1000.00');
    });
  });

  describe('searchClients', () => {
    it('matches by name (case-insensitive)', async () => {
      await service.createClient({ name: 'Acme Corp' });
      const results = await service.searchClients('acme');
      expect(results).toHaveLength(1);
    });
  });

  describe('getClientActivity', () => {
    it('throws NotFoundError for an unknown client', async () => {
      await expect(service.getClientActivity('missing')).rejects.toThrow(NotFoundError);
    });

    it('merges Deal/Invoice/Receipt into one newest-first feed', async () => {
      const client = await service.createClient({ name: 'Acme Corp' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Website Rebuild',
        totalValue: d('1000.00'),
        startDate: new Date(),
        createdByFounderId: 'founder-1',
      });
      const invoice = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '1000.00', // full payment, VAT-exempt so total is exactly 1000
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      const activity = await service.getClientActivity(client.id);
      const types = activity.map((a) => a.type);
      expect(types).toContain('DEAL_CREATED');
      expect(types).toContain('INVOICE_CREATED');
      expect(types).toContain('PAYMENT_RECEIVED');
      expect(types).toContain('INVOICE_PAID');
      // Newest-first ordering.
      expect(activity[0]!.occurredAt.getTime()).toBeGreaterThanOrEqual(
        activity[activity.length - 1]!.occurredAt.getTime(),
      );
    });
  });
});
