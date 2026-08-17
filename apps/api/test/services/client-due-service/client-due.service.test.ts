import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureError, expectUserFacingError } from '../../helpers/assert-error-copy.js';
import { Prisma } from '@prisma/client';
import type {
  AccountRole,
  Client,
  CreditNote,
  InvoiceLine,
  MoneyAccount,
  Receipt,
  ReceiptAllocation,
} from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { ClientDueServiceImpl } from '../../../src/services/client-due-service/client-due.service.js';
import { assertBalanced } from '../../helpers/balanced-posting.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { ClientRepository } from '../../../src/repositories/client-repository/types.js';
import type { Deal } from '@prisma/client';
import type { DealRepository } from '../../../src/repositories/deal-repository/types.js';
import type {
  InvoiceRepository,
  InvoiceWithDetails,
  InvoiceWithReceipts,
  ReceiptAllocationWithReceipt,
  ReceiptWithAllocations,
} from '../../../src/repositories/invoice-repository/types.js';
import type {
  InvoiceUnitOfWork,
  InvoiceWriteContext,
} from '../../../src/repositories/invoice-unit-of-work/types.js';
import type {
  CreditNoteUnitOfWork,
  CreditNoteWriteContext,
} from '../../../src/repositories/credit-note-unit-of-work/types.js';
import type { CreditNoteRepository } from '../../../src/repositories/credit-note-repository/types.js';
import type { ReceiptAllocationRepository } from '../../../src/repositories/receipt-allocation-repository/types.js';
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
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';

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
 *
 * The accrual conversion (Phase 3) adds the posting-rule assertions:
 * exactly which account each line debits and credits, against hand-computed
 * figures (R-06). The two that matter most are negative assertions — a
 * receipt posts NO revenue line at all (AC-106), and the invoice's issuing
 * entry is where revenue is now recognized instead.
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
      // The COLUMN's defaults, restated. This fake casts `as Client`, so
      // TypeScript cannot tell whether a field is missing — and a missing
      // `paymentTermDays` is not a harmless undefined here: it reaches
      // `computeDueDate` and produces an Invalid Date on every invoice,
      // which the fake would report as a passing test. Prisma supplies
      // these from the column defaults on the real path (migration
      // 20260817160000); this is the fake keeping up with it.
      paymentTermDays: 15,
      creditLimit: null,
      archivedAt: null,
      createdAt: new Date(),
    } as Client;
    this.rows.set(row.id, row);
    return row;
  }

  /** Test-only: set terms on an existing client, so a test can express
   * "this customer is on Net 30" without a repository write path that does
   * not exist yet. */
  setTerms(id: string, paymentTermDays: number) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, paymentTermDays });
  }

  /** Test-only: agree a credit limit. `null` is meaningful and different
   * from zero — no limit agreed, versus a limit of nothing. */
  setCreditLimit(id: string, creditLimit: Prisma.Decimal | null) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, creditLimit });
  }
  async findMany(filter: Parameters<ClientRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter((c) => filter.includeArchived || !c.archivedAt);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<ClientRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const { creditLimit: incomingLimit, ...rest } = data;
    const updated: Client = {
      ...row,
      ...rest,
      // `CreateClientData.creditLimit` accepts a string for callers'
      // convenience; the ROW always holds a Decimal or null. Prisma does
      // that coercion on the real path, so the fake does it here rather
      // than storing a string the service would then compare against a
      // Decimal.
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
  rows = new Map<string, InvoiceWithDetails>();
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
      // Per-line revenue account (Phase 3.4) — null means "fall back to the
      // invoice-level account", which is what the service resolves before
      // proposing the issuing entry's credit lines.
      revenueAccountId: l.revenueAccountId ?? null,
    }));
    const row: InvoiceWithDetails = {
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
      // FR-70 snapshot. `?? null` rather than passthrough: the columns are
      // nullable in the database and `undefined` is not a value it can
      // hold, so the fake must land on the same three-nulls-or-three-values
      // shape the CHECK constraint enforces.
      creditLimitAtIssue: data.creditLimitAtIssue ?? null,
      outstandingAfterIssue: data.outstandingAfterIssue ?? null,
      creditLimitOverage: data.creditLimitOverage ?? null,
      createdByFounderId: data.createdByFounderId,
      archivedAt: null,
      createdAt: new Date(),
      journalEntryId: data.journalEntryId ?? null,
      lines,
      receipts: [],
      receiptAllocations: [],
      creditNotes: [],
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
  attachReceipt(invoiceId: string, receipt: ReceiptWithAllocations) {
    this.rows.get(invoiceId)!.receipts.push(receipt);
  }
  /** Test-only: the FR-73 case where a receipt filed against one invoice
   * settles another — the allocation arrives at the TARGET invoice. */
  attachAllocation(invoiceId: string, allocation: ReceiptAllocationWithReceipt) {
    this.rows.get(invoiceId)!.receiptAllocations.push(allocation);
  }
  attachCreditNote(invoiceId: string, creditNote: CreditNote) {
    this.rows.get(invoiceId)!.creditNotes.push(creditNote);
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

// The revenue account keeps a code because a founder genuinely picks one
// by code when raising an invoice (`categoryAccountCode` / a Chart of
// Accounts pick-list). The two the ENGINE finds for itself carry roles
// instead, and deliberately non-seed codes to prove no code lookup remains.
const REVENUE_ACCOUNT = makeAccount({
  id: 'account-revenue',
  code: '4100',
  name: 'Project Revenue',
  type: 'REVENUE',
});

const VAT_PAYABLE_ACCOUNT = makeAccount({
  id: 'account-vat-payable',
  code: '9201',
  name: 'VAT Payable',
  type: 'LIABILITY',
  systemRole: 'TAX_PAYABLE',
});

const BANK_GL_ACCOUNT = makeAccount({
  id: 'account-bank-gl',
  code: '9202',
  name: 'Bank Account(s)',
  type: 'ASSET',
  systemRole: 'BANK',
});

/** A SECOND revenue category, so an invoice can be proved to split its
 * issuing credit across two of them (Phase 3.4, per-line revenue). */
const CONSULTING_REVENUE_ACCOUNT = makeAccount({
  id: 'account-revenue-consulting',
  code: '4200',
  name: 'Consulting Revenue',
  type: 'REVENUE',
});

const RECEIVABLE_ACCOUNT = makeAccount({
  id: 'account-receivable',
  code: '9203',
  name: 'Accounts Receivable',
  type: 'ASSET',
  systemRole: 'ACCOUNTS_RECEIVABLE',
});

const BAD_DEBT_ACCOUNT = makeAccount({
  id: 'account-bad-debt',
  code: '9204',
  name: 'Bad Debt Expense',
  type: 'EXPENSE',
  systemRole: 'BAD_DEBT_EXPENSE',
});

/** Contra-revenue: seeded as REVENUE-type, so DEBITING it reduces revenue
 * rather than raising an expense. */
const SALES_RETURNS_ACCOUNT = makeAccount({
  id: 'account-sales-returns',
  code: '9205',
  name: 'Sales Returns',
  type: 'REVENUE',
  systemRole: 'SALES_RETURNS',
});

const SALES_DISCOUNTS_ACCOUNT = makeAccount({
  id: 'account-sales-discounts',
  code: '9206',
  name: 'Sales Discounts',
  type: 'REVENUE',
  systemRole: 'SALES_DISCOUNTS',
});

/** One posted entry, reduced to what a posting-rule assertion actually
 * cares about: which account, how much, on which side. */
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

describe('ClientDueServiceImpl', () => {
  let clients: FakeClientRepo;
  let deals: FakeDealRepo;
  let invoices: FakeInvoiceRepo;
  let accounts: AccountRepository;
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let receiptUow: ReceiptUnitOfWork;
  let invoiceUow: InvoiceUnitOfWork;
  let creditNoteUow: CreditNoteUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: ClientDueServiceImpl;
  let postedInputs: PostedEntry[];
  let createdReceipts: unknown[];
  let createdAllocations: { receiptId: string; invoiceId: string; amountApplied: string }[];

  beforeEach(() => {
    clients = new FakeClientRepo();
    deals = new FakeDealRepo();
    invoices = new FakeInvoiceRepo();
    postedInputs = [];
    createdReceipts = [];
    createdAllocations = [];

    // Only the by-code lookups a FOUNDER drives survive on the repository —
    // picking a revenue account when raising an invoice.
    const BY_CODE: Record<string, typeof REVENUE_ACCOUNT> = {
      '4100': REVENUE_ACCOUNT,
      '4200': CONSULTING_REVENUE_ACCOUNT,
    };
    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(async (code: string) => BY_CODE[code] ?? null),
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

    // Everything the ENGINE finds for itself comes through the resolver —
    // and after the accrual conversion that is most of them: no account
    // code appears anywhere in the posting path (R-11/TR-COA-01).
    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        if (role === 'TAX_PAYABLE') return VAT_PAYABLE_ACCOUNT;
        if (role === 'BANK') return BANK_GL_ACCOUNT;
        if (role === 'ACCOUNTS_RECEIVABLE') return RECEIVABLE_ACCOUNT;
        if (role === 'BAD_DEBT_EXPENSE') return BAD_DEBT_ACCOUNT;
        if (role === 'SALES_RETURNS') return SALES_RETURNS_ACCOUNT;
        if (role === 'SALES_DISCOUNTS') return SALES_DISCOUNTS_ACCOUNT;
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
        // R-06 gap closed: the real JournalPostingService (and Trigger 1
        // behind it) rejects an unbalanced entry, but this fake used to
        // accept anything — so an unbalanced posting rule was invisible in
        // this whole suite. Now EVERY entry posted here is checked, not
        // only the ones an individual test happens to inspect.
        assertBalanced(input.lines);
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
        // Attached with an empty `allocations` array — a receipt with no
        // allocation rows is exactly the case where its one-to-one
        // `invoiceId` stays authoritative for the whole amount.
        invoices.attachReceipt(data.invoiceId, { ...row, allocations: [] });
        return row;
      }),
      findByInvoice: vi.fn(async () => []),
      findById: vi.fn(async () => null),
    };

    const fakeReceiptAllocationRepo: ReceiptAllocationRepository = {
      create: vi.fn(async (data) => {
        const row: ReceiptAllocation = {
          id: data.id,
          receiptId: data.receiptId,
          invoiceId: data.invoiceId,
          amountApplied: d(String(data.amountApplied)),
          createdAt: new Date(),
        };
        createdAllocations.push({
          receiptId: row.receiptId,
          invoiceId: row.invoiceId,
          amountApplied: row.amountApplied.toFixed(2),
        });
        // Mirrors what the real include would return on the next read: the
        // allocation reaches the TARGET invoice, and the anchor receipt
        // stops counting for its full amount because it now HAS
        // allocations.
        //
        // The allocation is attached WITH its receipt, because the real
        // include carries it — that receipt's `receivedDate` is the
        // allocation's only business date, and an as-at aging report reads
        // it. A fake that omitted it would make every allocation look
        // undated.
        const anchorReceipt = [...invoices.rows.values()]
          .flatMap((invoice) => invoice.receipts)
          .find((receipt) => receipt.id === row.receiptId);
        invoices.attachAllocation(row.invoiceId, {
          ...row,
          receipt: anchorReceipt as unknown as Receipt,
        });
        for (const invoice of invoices.rows.values()) {
          for (const receipt of invoice.receipts) {
            if (receipt.id === row.receiptId) receipt.allocations.push(row);
          }
        }
        return row;
      }),
      findByReceipt: vi.fn(async () => []),
      findByInvoice: vi.fn(async () => []),
    };

    const fakeCreditNoteRepo: CreditNoteRepository = {
      create: vi.fn(async (data) => {
        const row: CreditNote = {
          id: data.id,
          invoiceId: data.invoiceId,
          noteDate: data.noteDate,
          amount: d(String(data.amount)),
          kind: data.kind,
          reason: data.reason,
          journalEntryId: data.journalEntryId,
          createdByFounderId: data.createdByFounderId,
          createdAt: new Date(),
        };
        invoices.attachCreditNote(row.invoiceId, row);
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
          receiptAllocationRepository: fakeReceiptAllocationRepo,
        }),
    };

    invoiceUow = {
      runSerializable: async <T>(fn: (ctx: InvoiceWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          invoiceRepository: invoices,
        }),
    };

    creditNoteUow = {
      runSerializable: async <T>(fn: (ctx: CreditNoteWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          creditNoteRepository: fakeCreditNoteRepo,
        }),
    };

    events = fakeEvents();

    service = new ClientDueServiceImpl(
      clients,
      invoices,
      accounts,
      resolver,
      moneyAccounts,
      journalPosting,
      receiptUow,
      events,
      deals,
      invoiceUow,
      creditNoteUow,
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
          taxAmount: '5.00',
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
          taxAmount: '5.00',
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
          taxAmount: '5.00',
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
          taxAmount: '5.00',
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
          taxAmount: '0.00',
          lines: [],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    /**
     * FR-70 — BR-10 now means "the client's agreed terms", not a fixed 15.
     *
     * Asserted end to end through `createInvoice` rather than only against
     * `computeDueDate`, because the defect this guards is a WIRING one: the
     * pure function taking a term argument proves nothing about whether the
     * service passes the client's value or a leftover constant, and an
     * invoice dated 15 days out for a Net 30 customer is indistinguishable
     * from a correct one — a plausible date, on a real invoice, sent to a
     * real customer.
     */
    it("dates an invoice by the client's own terms (FR-70)", async () => {
      const { client, deal } = await makeClientAndDeal();
      clients.setTerms(client.id, 30);

      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        taxAmount: '5.00',
        issueDate: new Date('2026-04-01T00:00:00.000Z'),
        lines: [{ description: 'Work', amount: '100.00' }],
        createdByFounderId: 'founder-1',
      });

      // 2026-04-01 + 30 days = 2026-05-01. Worked out by hand: April has
      // 30 days, so thirty days after the 1st is the 1st of May.
      expect(invoice.invoice.dueDate.toISOString()).toBe('2026-05-01T00:00:00.000Z');
    });

    it('dates an invoice for an unconfigured client exactly as BR-10 always did', async () => {
      // The reason the column defaults to 15: a client nobody has touched
      // must produce the date this service produced before terms existed.
      const { client, deal } = await makeClientAndDeal();

      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        taxAmount: '5.00',
        issueDate: new Date('2026-04-01T00:00:00.000Z'),
        lines: [{ description: 'Work', amount: '100.00' }],
        createdByFounderId: 'founder-1',
      });

      expect(invoice.invoice.dueDate.toISOString()).toBe('2026-04-16T00:00:00.000Z');
    });

    it('dates an invoice for a due-on-receipt client on the issue date itself', async () => {
      const { client, deal } = await makeClientAndDeal();
      clients.setTerms(client.id, 0);

      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        taxAmount: '5.00',
        issueDate: new Date('2026-04-01T00:00:00.000Z'),
        lines: [{ description: 'Work', amount: '100.00' }],
        createdByFounderId: 'founder-1',
      });

      expect(invoice.invoice.dueDate.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    });

    it('rejects a non-positive line amount', async () => {
      const { client, deal } = await makeClientAndDeal();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          taxAmount: '0.00',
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
          taxAmount: '49.95',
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
          taxAmount: '0.00',
          lines: [{ description: 'Work', amount: '100.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    // The name of this test used to be "computes subtotal/VAT correctly".
    // Half of that stopped being true at M22: this service computes the
    // SUBTOTAL from its lines, and is HANDED the tax. Both figures are still
    // worth asserting here — they both end up on the invoice — but they get
    // there by different routes now, and a test claiming the service
    // computes VAT would be describing a responsibility it no longer has.
    it('sums the subtotal from its lines, stores the tax it was handed, and publishes invoice.created', async () => {
      const { client, deal } = await makeClientAndDeal();
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        taxAmount: '50.00',
        lines: [
          { description: 'Design', quantity: '2', unitPrice: '300.00', amount: '600.00' },
          { description: 'Development', amount: '400.00' },
        ],
        createdByFounderId: 'founder-1',
      });

      // Hand-computed: 600.00 + 400.00 = 1,000.00, summed by this service.
      expect(invoice.invoice.subtotal.toFixed(2)).toBe('1000.00');
      // Stored verbatim from the input, not re-derived — the tax module
      // produced 50.00 and this service's only job was not to lose it.
      expect(invoice.invoice.vatAmount.toFixed(2)).toBe('50.00');
      expect(invoice.totalAmount.toFixed(2)).toBe('1050.00');
      expect(invoice.status).toBe('UNPAID');
      expect(invoice.invoice.dealId).toBe(deal.id);
      expect(events.events.map((e) => e.eventType)).toContain('invoice.created');
    });

    it('accepts vatExempt with a reason and posts zero VAT', async () => {
      const { client, deal } = await makeClientAndDeal();
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '500.00' }],
        createdByFounderId: 'founder-1',
      });
      // Zero because the tax module returned zero, NOT because this service
      // read `vatExempt` and decided so. The flag is stored (BR-15 wants the
      // reason on record) and is no longer an input to any calculation here.
      expect(invoice.invoice.vatAmount.toFixed(2)).toBe('0.00');
      expect(invoice.totalAmount.toFixed(2)).toBe('500.00');
    });

    /**
     * FR-213, and the test that proves the responsibility actually MOVED
     * rather than merely being renamed.
     *
     * Every other tax assertion in this file passes 5% of the subtotal,
     * because that is what the Bangladesh module returns — so all of them
     * would still pass if this service quietly went on computing the tax
     * itself and ignored its input. This one hands it a figure that is NOT
     * 5% of anything and requires it to be honoured exactly.
     *
     * Under the old code this test was impossible to write: there was no
     * input to disagree with. Under the new seam it is the difference
     * between a core that stores what the module decided and a core that
     * has an opinion of its own.
     *
     * 123.45 on a 1,000.00 invoice is 12.345%, a rate no jurisdiction here
     * levies, chosen so no plausible internal calculation could coincide
     * with it.
     */
    it('stores the tax amount it is handed even when it is not 5% — the core computes no tax (FR-213)', async () => {
      const { client, deal } = await makeClientAndDeal();
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        taxAmount: '123.45',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });

      expect(invoice.invoice.vatAmount.toFixed(2)).toBe('123.45');
      // And it flows through to the posted entry, not just the row:
      //   Dr Accounts Receivable  1,123.45
      //     Cr Project Revenue     1,000.00
      //     Cr VAT Payable           123.45
      //   debits 1,123.45 = credits 1,123.45
      expect(invoice.totalAmount.toFixed(2)).toBe('1123.45');
    });

    it('refuses a negative tax amount', async () => {
      // A negative tax would credit TAX_PAYABLE the wrong way round and the
      // entry would still balance — wrong AND invisible, which is why the
      // core keeps this one check. It is not a tax rule: what the amount
      // should BE is the module's business, that it is well-formed at all
      // is the posting gateway's.
      const { client, deal } = await makeClientAndDeal();
      await expect(
        service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: false,
          taxAmount: '-1.00',
          lines: [{ description: 'Work', amount: '1000.00' }],
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    // ── THE ACCRUAL POSTING RULE (R-06: exact debit and credit against a
    //    hand-computed expectation) ──────────────────────────────────────
    it('posts Dr Accounts Receivable 1050.00 / Cr Revenue 1000.00 / Cr VAT Payable 50.00', async () => {
      const { client, deal } = await makeClientAndDeal();
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: false,
        taxAmount: '50.00',
        lines: [
          { description: 'Design', amount: '600.00' },
          { description: 'Development', amount: '400.00' },
        ],
        createdByFounderId: 'founder-1',
      });

      // Hand-computed: subtotal 600.00 + 400.00 = 1000.00; VAT at the flat
      // 5% = 50.00; gross owed = 1050.00. AR carries the gross because that
      // is what the client owes, including the tax collected on the
      // government's behalf.
      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0]!;
      expect(posted.entryType).toBe('REVENUE');
      expect(posted.sourceType).toBe('INVOICE');
      expect(posted.sourceId).toBe(invoice.invoice.id);

      const byAccount = linesByAccount(posted);
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '1050.00', credit: '0.00' });
      expect(byAccount[REVENUE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(byAccount[VAT_PAYABLE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '50.00' });
      // Three lines and no more — nothing touches a money location at
      // issue, because no cash has moved.
      expect(posted.lines).toHaveLength(3);
      expect(posted.lines.every((line) => line.moneyAccountId === undefined)).toBe(true);
    });

    it('omits the VAT Payable line entirely for a VAT-exempt invoice', async () => {
      const { client, deal } = await makeClientAndDeal();
      await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '500.00' }],
        createdByFounderId: 'founder-1',
      });

      const byAccount = linesByAccount(postedInputs[0]!);
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '500.00', credit: '0.00' });
      expect(byAccount[REVENUE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '500.00' });
      expect(byAccount[VAT_PAYABLE_ACCOUNT.id]).toBeUndefined();
      expect(postedInputs[0]!.lines).toHaveLength(2);
      // A business that charges no VAT never even asks for the role.
      expect(resolver.resolve).not.toHaveBeenCalledWith('TAX_PAYABLE');
    });

    it('splits the revenue credit across per-line revenue categories (Phase 3.4)', async () => {
      const { client, deal } = await makeClientAndDeal();
      await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [
          // No code of its own — falls back to the invoice's 4100.
          { description: 'Design', amount: '600.00' },
          { description: 'Advisory', amount: '250.00', revenueAccountCode: '4200' },
          // Same category as the line above: the two merge into ONE credit
          // line of 400.00, not two lines against the same account.
          { description: 'Workshop', amount: '150.00', revenueAccountCode: '4200' },
        ],
        createdByFounderId: 'founder-1',
      });

      // Hand-computed: 600.00 to Project Revenue, 250.00 + 150.00 = 400.00
      // to Consulting Revenue, AR debited 1000.00. VAT-exempt, so gross
      // equals subtotal and the two credits sum to the debit exactly.
      const posted = postedInputs[0]!;
      const byAccount = linesByAccount(posted);
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[REVENUE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '600.00' });
      expect(byAccount[CONSULTING_REVENUE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '400.00' });
      expect(posted.lines).toHaveLength(3);
    });

    it('links the invoice to the entry that issued it, and posts before the row exists', async () => {
      const { client, deal } = await makeClientAndDeal();
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '100.00' }],
        createdByFounderId: 'founder-1',
      });

      // The whole point of AUD-03/C-05: an invoice is no longer a
      // subledger record that never touched the ledger.
      expect(invoice.invoice.journalEntryId).toBeTruthy();
      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('invoice.created');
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
      // FR-70 — unwrap the envelope here so every caller of this helper
      // keeps working on the invoice itself. The warnings are asserted
      // directly against `createInvoice` where they are the subject.
      const { created } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt,
        vatExemptReason: vatExempt ? 'Export of services' : undefined,
        // What the tax module returns for these terms, spelled here because
        // the service is HANDED the amount now and no longer derives it:
        // 1,000.00 x 5% = 50.00, or 0.00 when the supply is exempt.
        taxAmount: vatExempt ? '0.00' : '50.00',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });
      return created;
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

    // ── THE RULE THAT REVERSES PREVIOUS BEHAVIOUR ─────────────────────
    it('posts Dr Money 1050.00 / Cr Accounts Receivable 1050.00 — and NO revenue at all', async () => {
      const invoice = await makeInvoice();
      const receipt = await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '1050.00', // full payment
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      // Two entries exist now: the invoice's issue at [0], this receipt at
      // [1]. The receipt's entry is the one under test.
      expect(postedInputs).toHaveLength(2);
      const posted = postedInputs[1]!;
      expect(posted.entryType).toBe('TRANSFER');
      expect(posted.sourceType).toBe('RECEIPT');
      expect(posted.sourceId).toBe(receipt.id);

      // Hand-computed: the client owed 1050.00 gross; they paid all of it.
      // Cash rises 1050.00, the receivable falls 1050.00, and NOTHING
      // else moves.
      const byAccount = linesByAccount(posted);
      expect(byAccount[BANK_GL_ACCOUNT.id]).toEqual({ debit: '1050.00', credit: '0.00' });
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1050.00' });
      expect(posted.lines).toHaveLength(2);

      // AC-106, stated as an assertion: a customer payment is not a sale.
      // The revenue was recognized at issue; crediting it again here would
      // report the same 1000.00 twice.
      expect(byAccount[REVENUE_ACCOUNT.id]).toBeUndefined();
      expect(byAccount[VAT_PAYABLE_ACCOUNT.id]).toBeUndefined();

      // The money line names the specific Money Location, which is what
      // Trigger 3's BR-19 floor and reconciliation both key off.
      expect(posted.lines[0]!.moneyAccountId).toBe(MONEY_ACCOUNT.id);

      expect(createdReceipts).toHaveLength(1);
      const created = createdReceipts[0] as { journalEntryId: string };
      expect(created.journalEntryId).toBe(receipt.journalEntryId);
      expect(receipt.journalEntryId).toBeTruthy();

      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('client.receiptRecorded');
    });

    it('posts the same two lines for a VAT-exempt invoice — the split happened at issue', async () => {
      const invoice = await makeInvoice(true);
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '1000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      // A settlement never splits anything: whether the invoice carried VAT
      // or not, cash in equals receivable out. The VAT/revenue split is a
      // property of the INVOICE, and it was made when the invoice was
      // issued.
      const byAccount = linesByAccount(postedInputs[1]!);
      expect(byAccount[BANK_GL_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(postedInputs[1]!.lines).toHaveLength(2);
    });

    it('writes no allocation rows for an ordinary single-invoice receipt', async () => {
      const invoice = await makeInvoice(true);
      await service.recordReceipt({
        invoiceId: invoice.invoice.id,
        amount: '400.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      // Nothing pre-existing needs migrating: with no allocation rows, the
      // one-to-one `Receipt.invoiceId` stays authoritative, exactly as it
      // was before FR-73 existed.
      expect(createdAllocations).toHaveLength(0);
      const after = await service.getInvoice(invoice.invoice.id);
      expect(after.totalReceived.toFixed(2)).toBe('400.00');
      expect(after.outstandingAmount.toFixed(2)).toBe('600.00');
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

  describe('recordReceipt — allocations across several invoices (FR-73)', () => {
    async function makeInvoiceFor(clientId: string, dealId: string, amount: string) {
      // FR-70 — unwrap the envelope here so every caller of this helper
      // keeps working on the invoice itself. The warnings are asserted
      // directly against `createInvoice` where they are the subject.
      const { created } = await service.createInvoice({
        clientId,
        dealId,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount }],
        createdByFounderId: 'founder-1',
      });
      return created;
    }

    async function twoInvoices() {
      const client = await service.createClient({ name: 'Acme Corp' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Website Rebuild',
        totalValue: d('1000.00'),
        startDate: new Date(),
        createdByFounderId: 'founder-1',
      });
      const first = await makeInvoiceFor(client.id, deal.id, '400.00');
      const second = await makeInvoiceFor(client.id, deal.id, '600.00');
      return { first: first.invoice, second: second.invoice };
    }

    it('settles two invoices from one receipt, crediting AR once for the whole amount', async () => {
      const { first, second } = await twoInvoices();
      await service.recordReceipt({
        invoiceId: first.id,
        amount: '1000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
        allocations: [
          { invoiceId: first.id, amount: '400.00' },
          { invoiceId: second.id, amount: '600.00' },
        ],
      });

      // Hand-computed: 400.00 + 600.00 = 1000.00 received. The ledger sees
      // ONE settlement — Accounts Receivable is a single account, so the
      // split lives in the allocation rows, not in extra journal lines.
      const posted = postedInputs[2]!; // [0] and [1] are the two issues
      const byAccount = linesByAccount(posted);
      expect(byAccount[BANK_GL_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(posted.lines).toHaveLength(2);

      expect(createdAllocations.map((a) => [a.invoiceId, a.amountApplied])).toEqual([
        [first.id, '400.00'],
        [second.id, '600.00'],
      ]);

      // Both invoices are now fully settled, and the one the receipt was
      // NOT filed against knows it — which the one-to-one column alone
      // could never express.
      expect((await service.getInvoice(first.id)).outstandingAmount.toFixed(2)).toBe('0.00');
      expect((await service.getInvoice(second.id)).outstandingAmount.toFixed(2)).toBe('0.00');
    });

    it('rejects allocations that total more than the receipt', async () => {
      const { first, second } = await twoInvoices();
      const error = await captureError(
        service.recordReceipt({
          invoiceId: first.id,
          amount: '500.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
          allocations: [
            { invoiceId: first.id, amount: '400.00' },
            { invoiceId: second.id, amount: '600.00' },
          ],
        }),
      );

      // Asserted on the FACTS the user needs, not on the sentence carrying
      // them: what they shared out (1,000), what actually came in (500),
      // and by how much they are over (500). A regex on the phrasing breaks
      // on the next rewording and never checked a single figure.
      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['৳ 1,000', '৳ 500'],
      });
    });

    it('rejects an allocation larger than that invoice owes', async () => {
      const { first, second } = await twoInvoices();
      const error = await captureError(
        service.recordReceipt({
          invoiceId: first.id,
          amount: '1000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
          // The first invoice is only for 400.00.
          allocations: [
            { invoiceId: first.id, amount: '500.00' },
            { invoiceId: second.id, amount: '500.00' },
          ],
        }),
      );

      // Names the invoice and both figures — what was put against it and
      // what is actually left on it — because the user's next action is to
      // lower one of the two.
      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['৳ 500', '৳ 400', first.invoiceNumber],
      });
    });

    it('rejects a receipt whose allocations leave part of it unassigned', async () => {
      const { first, second } = await twoInvoices();
      const error = await captureError(
        service.recordReceipt({
          invoiceId: first.id,
          amount: '1000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
          allocations: [
            { invoiceId: first.id, amount: '400.00' },
            { invoiceId: second.id, amount: '500.00' },
          ],
        }),
      );

      // The unassigned remainder is stated as a positive figure with the
      // direction in words — never "-৳ 100" — so it reads as an amount to
      // place rather than a number to interpret.
      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['৳ 900', '৳ 1,000', '৳ 100'],
      });
    });

    it('rejects the same invoice appearing twice', async () => {
      const { first } = await twoInvoices();
      await expect(
        service.recordReceipt({
          invoiceId: first.id,
          amount: '400.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
          allocations: [
            { invoiceId: first.id, amount: '200.00' },
            { invoiceId: first.id, amount: '200.00' },
          ],
        }),
      ).rejects.toThrow(/appears twice/);
    });
  });

  describe('recordCreditNote', () => {
    async function makeInvoice() {
      const client = await service.createClient({ name: 'Acme Corp' });
      const deal = await deals.create({
        id: generateId(),
        clientId: client.id,
        title: 'Website Rebuild',
        totalValue: d('1000.00'),
        startDate: new Date(),
        createdByFounderId: 'founder-1',
      });
      // FR-70 — unwrap the envelope here so every caller of this helper
      // keeps working on the invoice itself. The warnings are asserted
      // directly against `createInvoice` where they are the subject.
      const { created } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });
      return created;
    }

    it('writes off a bad debt: Dr Bad Debt Expense 1000.00 / Cr Accounts Receivable 1000.00', async () => {
      const invoice = await makeInvoice();
      const creditNote = await service.recordCreditNote({
        invoiceId: invoice.invoice.id,
        amount: '1000.00',
        kind: 'BAD_DEBT_WRITE_OFF',
        reason: 'Client entered liquidation',
        createdByFounderId: 'founder-1',
      });

      const posted = postedInputs[1]!;
      expect(posted.entryType).toBe('EXPENSE');
      expect(posted.sourceType).toBe('CREDIT_NOTE');
      expect(posted.sourceId).toBe(creditNote.id);

      const byAccount = linesByAccount(posted);
      expect(byAccount[BAD_DEBT_ACCOUNT.id]).toEqual({ debit: '1000.00', credit: '0.00' });
      expect(byAccount[RECEIVABLE_ACCOUNT.id]).toEqual({ debit: '0.00', credit: '1000.00' });
      expect(posted.lines).toHaveLength(2);
      // No cash moved.
      expect(posted.lines.every((line) => line.moneyAccountId === undefined)).toBe(true);

      // The receivable is gone, and so is the amount the client owes.
      const after = await service.getInvoice(invoice.invoice.id);
      expect(after.totalAmount.toFixed(2)).toBe('0.00');
      expect(after.outstandingAmount.toFixed(2)).toBe('0.00');
      // Never counted as cash collected — a written-off invoice was not
      // received, it stopped being owed.
      expect(after.totalReceived.toFixed(2)).toBe('0.00');
    });

    it('debits Sales Returns for a return, and Sales Discounts for a discount', async () => {
      const returned = await makeInvoice();
      await service.recordCreditNote({
        invoiceId: returned.invoice.id,
        amount: '250.00',
        kind: 'SALES_RETURN',
        reason: 'Two workshops cancelled',
        createdByFounderId: 'founder-1',
      });
      const returnEntry = postedInputs[1]!;
      expect(returnEntry.entryType).toBe('REVENUE');
      expect(linesByAccount(returnEntry)[SALES_RETURNS_ACCOUNT.id]).toEqual({
        debit: '250.00',
        credit: '0.00',
      });
      expect(linesByAccount(returnEntry)[RECEIVABLE_ACCOUNT.id]).toEqual({
        debit: '0.00',
        credit: '250.00',
      });

      const discounted = await makeInvoice();
      await service.recordCreditNote({
        invoiceId: discounted.invoice.id,
        amount: '100.00',
        kind: 'SALES_DISCOUNT',
        reason: 'Goodwill discount for the delay',
        createdByFounderId: 'founder-1',
      });
      const discountEntry = postedInputs[3]!;
      expect(linesByAccount(discountEntry)[SALES_DISCOUNTS_ACCOUNT.id]).toEqual({
        debit: '100.00',
        credit: '0.00',
      });
      expect(linesByAccount(discountEntry)[RECEIVABLE_ACCOUNT.id]).toEqual({
        debit: '0.00',
        credit: '100.00',
      });
    });

    it('leaves the remaining balance receivable after a partial credit', async () => {
      const invoice = await makeInvoice();
      await service.recordCreditNote({
        invoiceId: invoice.invoice.id,
        amount: '250.00',
        kind: 'SALES_RETURN',
        reason: 'Two workshops cancelled',
        createdByFounderId: 'founder-1',
      });

      // Hand-computed: 1000.00 invoiced, 250.00 credited, 750.00 still owed.
      const after = await service.getInvoice(invoice.invoice.id);
      expect(after.totalAmount.toFixed(2)).toBe('750.00');
      expect(after.outstandingAmount.toFixed(2)).toBe('750.00');

      // And a receipt may now only settle what is genuinely left.
      const error = await captureError(
        service.recordCreditNote({
          invoiceId: invoice.invoice.id,
          amount: '800.00',
          kind: 'BAD_DEBT_WRITE_OFF',
          reason: 'Client vanished',
          createdByFounderId: 'founder-1',
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['৳ 800', '৳ 750', invoice.invoice.invoiceNumber],
      });
    });

    it('rejects a blank reason, a non-positive amount, and an unknown invoice', async () => {
      const invoice = await makeInvoice();
      await expect(
        service.recordCreditNote({
          invoiceId: invoice.invoice.id,
          amount: '100.00',
          kind: 'BAD_DEBT_WRITE_OFF',
          reason: '   ',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
      await expect(
        service.recordCreditNote({
          invoiceId: invoice.invoice.id,
          amount: '0.00',
          kind: 'SALES_RETURN',
          reason: 'Nothing returned',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
      await expect(
        service.recordCreditNote({
          invoiceId: 'missing',
          amount: '100.00',
          kind: 'SALES_RETURN',
          reason: 'Returned',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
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
        taxAmount: '0.00',
        vatExemptReason: 'Export of services',
        lines: [{ description: 'Work', amount: '1000.00' }],
        createdByFounderId: 'founder-1',
      });

      const report = await service.getClientDueReport();
      expect(report.companyTotalDue.toFixed(2)).toBe('1000.00');
      expect(report.clients).toHaveLength(1);
      expect(report.clients[0]!.totalDue.toFixed(2)).toBe('1000.00');
    });

    /**
     * FR-70 — the credit limit WARNS and never refuses (ruled 2026-08-17).
     *
     * The distinction being defended: BR-19's money floor refuses because
     * the cash genuinely is not there, so the transaction could not have
     * happened. A customer going over their credit limit is a business
     * judgement and the sale DID happen — refusing to record it pushes the
     * founder to record it wrongly somewhere else.
     */
    describe('credit limit', () => {
      async function clientWithLimit(limit: string | null) {
        const client = await service.createClient({ name: 'Acme Corp' });
        clients.setCreditLimit(client.id, limit === null ? null : d(limit));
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

      async function invoiceFor(client: Client, deal: Deal, amount: string) {
        return service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: true,
          taxAmount: '0.00',
          vatExemptReason: 'Export of services',
          lines: [{ description: 'Work', amount }],
          createdByFounderId: 'founder-1',
        });
      }

      it('records the invoice and warns, rather than refusing it', async () => {
        // Limit ৳1,000. An invoice of ৳1,200 takes them ৳200 over.
        const { client, deal } = await clientWithLimit('1000.00');
        const result = await invoiceFor(client, deal, '1200.00');

        // The invoice EXISTS. This is the whole ruling.
        expect(result.created.invoice.id).toBeTruthy();
        expect(result.created.invoice.subtotal.toFixed(2)).toBe('1200.00');

        expect(result.warnings).toHaveLength(1);
        expect(result.warnings[0]!.code).toBe('CREDIT_LIMIT_EXCEEDED');
        expect(result.warnings[0]!.details).toEqual({
          clientId: client.id,
          creditLimit: '1000.00',
          outstandingAfter: '1200.00',
          overage: '200.00',
        });
        // The sentence names all three figures — a warning that a limit was
        // exceeded without saying by how much sends the reader off to look
        // it up, which is when they stop reading warnings.
        // `formatTaka` drops a trailing `.00`, so these are the strings a
        // founder actually reads. The `details` above carry the exact 2dp
        // figures for anything that needs to compute.
        expect(result.warnings[0]!.message).toContain('৳ 1,200');
        expect(result.warnings[0]!.message).toContain('৳ 200 more');
        expect(result.warnings[0]!.message).toContain('৳ 1,000 limit');
      });

      it('counts what was ALREADY outstanding, not just this invoice', async () => {
        // Limit ৳1,000. Two invoices of ৳600 each: the first is inside the
        // limit, the second takes the balance to ৳1,200 — ৳200 over.
        const { client, deal } = await clientWithLimit('1000.00');

        const first = await invoiceFor(client, deal, '600.00');
        expect(first.warnings).toEqual([]);

        const second = await invoiceFor(client, deal, '600.00');
        expect(second.warnings).toHaveLength(1);
        expect(second.warnings[0]!.details.outstandingAfter).toBe('1200.00');
        expect(second.warnings[0]!.details.overage).toBe('200.00');
      });

      it('says nothing when the limit is respected exactly', async () => {
        // Boundary: ৳1,000 against a ৳1,000 limit is AT the limit, not over
        // it. An overage of zero is not a breach.
        const { client, deal } = await clientWithLimit('1000.00');
        const result = await invoiceFor(client, deal, '1000.00');
        expect(result.warnings).toEqual([]);
      });

      it('says nothing when no limit was agreed, however large the invoice', async () => {
        const { client, deal } = await clientWithLimit(null);
        const result = await invoiceFor(client, deal, '9999999.00');
        expect(result.warnings).toEqual([]);
      });

      it('treats a limit of zero as a real limit, not as no limit', async () => {
        // "Cash only". Any invoice at all breaches it — which is exactly
        // why `creditLimit` is nullable rather than defaulted to zero.
        const { client, deal } = await clientWithLimit('0.00');
        const result = await invoiceFor(client, deal, '1.00');
        expect(result.warnings).toHaveLength(1);
        expect(result.warnings[0]!.details.overage).toBe('1.00');
      });

      /**
       * The snapshot. It exists because the question asked later — "was
       * this invoice raised over the limit?" — CANNOT be re-derived: both
       * the limit and the balance move afterwards.
       */
      describe('what is recorded on the invoice', () => {
        it('stores the limit, the balance after, and the overage on a breach', async () => {
          const { client, deal } = await clientWithLimit('1000.00');
          const result = await invoiceFor(client, deal, '1200.00');

          expect(result.created.invoice.creditLimitAtIssue?.toFixed(2)).toBe('1000.00');
          expect(result.created.invoice.outstandingAfterIssue?.toFixed(2)).toBe('1200.00');
          expect(result.created.invoice.creditLimitOverage?.toFixed(2)).toBe('200.00');
        });

        it('records a limit that was RESPECTED, with an overage of zero', async () => {
          // Distinguishable from "no limit agreed", which is the point of
          // storing anything at all in this case: it is what lets someone
          // say which invoices were ever SUBJECT to a limit.
          const { client, deal } = await clientWithLimit('1000.00');
          const result = await invoiceFor(client, deal, '400.00');

          expect(result.created.invoice.creditLimitAtIssue?.toFixed(2)).toBe('1000.00');
          expect(result.created.invoice.creditLimitOverage?.toFixed(2)).toBe('0.00');
        });

        it('records all three as null when no limit was agreed', async () => {
          const { client, deal } = await clientWithLimit(null);
          const result = await invoiceFor(client, deal, '400.00');

          expect(result.created.invoice.creditLimitAtIssue).toBeNull();
          expect(result.created.invoice.outstandingAfterIssue).toBeNull();
          expect(result.created.invoice.creditLimitOverage).toBeNull();
        });

        it('is a snapshot: changing the limit afterwards does not rewrite it', async () => {
          // The reason the column holds a VALUE and not a reference. If it
          // were a join to the client's current limit, renegotiating would
          // silently rewrite history and the stored evidence would answer a
          // question nobody asked.
          const { client, deal } = await clientWithLimit('1000.00');
          const result = await invoiceFor(client, deal, '1200.00');

          clients.setCreditLimit(client.id, d('5000.00'));

          expect(result.created.invoice.creditLimitAtIssue?.toFixed(2)).toBe('1000.00');
          expect(result.created.invoice.creditLimitOverage?.toFixed(2)).toBe('200.00');
        });
      });
    });

    /**
     * DU-02 — the as-at report.
     *
     * The defect these guard is the one that does not look like a defect: an
     * as-at report built from TODAY's outstanding balances re-bucketed
     * against old due dates is internally consistent and every figure in it
     * is real. It is simply wrong, and wrong in the flattering direction —
     * it understates what was owed at period end by whatever has been
     * collected since.
     */
    describe('as at a past date (DU-02)', () => {
      // All three are in the PAST relative to the real clock, deliberately.
      // Several assertions below compare an as-at report against a "today"
      // report, and a fixture dated in the future would be filtered out of
      // the second one by the issued-after rule — the test would then fail
      // for a reason that has nothing to do with what it is checking.
      const ISSUE = new Date('2026-06-01T00:00:00.000Z');
      const PERIOD_END = new Date('2026-06-30T00:00:00.000Z');
      const AFTER_PERIOD_END = new Date('2026-07-15T00:00:00.000Z');

      async function invoicedClient(amount: string) {
        const client = await service.createClient({ name: 'Acme Corp' });
        const deal = await deals.create({
          id: generateId(),
          clientId: client.id,
          title: 'Website Rebuild',
          totalValue: d(amount),
          startDate: ISSUE,
          createdByFounderId: 'founder-1',
        });
        const { created: invoice } = await service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: true,
          taxAmount: '0.00',
          vatExemptReason: 'Export of services',
          issueDate: ISSUE,
          lines: [{ description: 'Work', amount }],
          createdByFounderId: 'founder-1',
        });
        return { client, invoice };
      }

      it('still shows an invoice settled AFTER the as-at date as outstanding', async () => {
        // The case the whole feature turns on. ৳1,000 invoiced on
        // 1 June, paid in full on 15 July.
        //
        //   as at 30 June → ৳1,000 outstanding (the money had not arrived;
        //                   June's books say it was owed)
        //   today         → ৳0 outstanding
        const { invoice } = await invoicedClient('1000.00');
        invoices.attachReceipt(invoice.invoice.id, {
          id: generateId(),
          invoiceId: invoice.invoice.id,
          amount: d('1000.00'),
          moneyAccountId: 'ma-1',
          receivedDate: AFTER_PERIOD_END,
          method: null,
          note: null,
          journalEntryId: 'je-1',
          createdByFounderId: 'founder-1',
          createdAt: new Date(),
          allocations: [],
        });

        const atPeriodEnd = await service.getClientDueReport(PERIOD_END);
        expect(atPeriodEnd.companyTotalDue.toFixed(2)).toBe('1000.00');
        expect(atPeriodEnd.clients[0]!.invoices[0]!.totalReceived.toFixed(2)).toBe('0.00');
        expect(atPeriodEnd.clients[0]!.invoices[0]!.status).toBe('UNPAID');

        const today = await service.getClientDueReport(new Date());
        expect(today.companyTotalDue.toFixed(2)).toBe('0.00');
        expect(today.clients[0]!.invoices[0]!.status).toBe('PAID');
      });

      it('counts a settlement dated ON the as-at date', async () => {
        // Inclusive of the boundary: a report "as at 30 June" is about the
        // state at the END of the 30th, so money received that day is in.
        const { invoice } = await invoicedClient('1000.00');
        invoices.attachReceipt(invoice.invoice.id, {
          id: generateId(),
          invoiceId: invoice.invoice.id,
          amount: d('400.00'),
          moneyAccountId: 'ma-1',
          receivedDate: PERIOD_END,
          method: null,
          note: null,
          journalEntryId: 'je-1',
          createdByFounderId: 'founder-1',
          createdAt: new Date(),
          allocations: [],
        });

        const report = await service.getClientDueReport(PERIOD_END);
        // 1,000.00 invoiced less 400.00 received = 600.00 still owed.
        expect(report.companyTotalDue.toFixed(2)).toBe('600.00');
        expect(report.clients[0]!.invoices[0]!.status).toBe('PARTIALLY_PAID');
      });

      it('excludes an invoice ISSUED after the as-at date entirely', async () => {
        // The other half. An invoice raised in July did not exist on
        // 30 June; counting it would overstate what was owed AND land it in
        // the current bucket, since its due date is still ahead.
        const client = await service.createClient({ name: 'Acme Corp' });
        const deal = await deals.create({
          id: generateId(),
          clientId: client.id,
          title: 'Later work',
          totalValue: d('500.00'),
          startDate: AFTER_PERIOD_END,
          createdByFounderId: 'founder-1',
        });
        await service.createInvoice({
          clientId: client.id,
          dealId: deal.id,
          revenueAccountCode: '4100',
          vatExempt: true,
          taxAmount: '0.00',
          vatExemptReason: 'Export of services',
          issueDate: AFTER_PERIOD_END,
          lines: [{ description: 'Work', amount: '500.00' }],
          createdByFounderId: 'founder-1',
        });

        const atPeriodEnd = await service.getClientDueReport(PERIOD_END);
        expect(atPeriodEnd.companyTotalDue.toFixed(2)).toBe('0.00');
        expect(atPeriodEnd.clients[0]!.invoices).toHaveLength(0);

        const today = await service.getClientDueReport(new Date());
        expect(today.companyTotalDue.toFixed(2)).toBe('500.00');
      });

      it('ages the invoice by its own due date, not by how long ago it was paid', async () => {
        // Issued 1 June on Net 15, so due 16 June — 14 days before the
        // as-at date, which is the 1-30 bucket. Hand-computed:
        // 2026-06-16 + 14 days = 2026-06-30.
        const { invoice } = await invoicedClient('1000.00');
        expect(invoice.invoice.dueDate.toISOString()).toBe('2026-06-16T00:00:00.000Z');

        const report = await service.getClientDueReport(PERIOD_END);
        const oneToThirty = report.aging.find((bucket) => bucket.label === '1-30');
        expect(oneToThirty!.amount.toFixed(2)).toBe('1000.00');
        expect(report.overdueTotal.toFixed(2)).toBe('1000.00');
      });

      it('defaults to now, so every existing caller is unchanged', async () => {
        const { invoice } = await invoicedClient('1000.00');
        invoices.attachReceipt(invoice.invoice.id, {
          id: generateId(),
          invoiceId: invoice.invoice.id,
          amount: d('1000.00'),
          moneyAccountId: 'ma-1',
          receivedDate: AFTER_PERIOD_END,
          method: null,
          note: null,
          journalEntryId: 'je-1',
          createdByFounderId: 'founder-1',
          createdAt: new Date(),
          allocations: [],
        });

        const withNoArgument = await service.getClientDueReport();
        expect(withNoArgument.companyTotalDue.toFixed(2)).toBe('0.00');
      });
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
      const { created: invoice } = await service.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: '4100',
        vatExempt: true,
        taxAmount: '0.00',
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
