import { Prisma, type Client, type Receipt } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { clientRepository } from '../../repositories/client-repository/client.repository.js';
import type { ClientRepository } from '../../repositories/client-repository/types.js';
import { dealRepository } from '../../repositories/deal-repository/deal.repository.js';
import type { DealRepository } from '../../repositories/deal-repository/types.js';
import { invoiceRepository } from '../../repositories/invoice-repository/invoice.repository.js';
import type {
  InvoiceRepository,
  InvoiceWithReceipts,
} from '../../repositories/invoice-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { receiptUnitOfWork } from '../../repositories/receipt-unit-of-work/receipt-unit-of-work.js';
import type { ReceiptUnitOfWork } from '../../repositories/receipt-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import {
  buildAgingBuckets,
  computeDueDate,
  computeInvoiceDue,
  computeSubtotal,
  computeVatAmount,
  splitReceiptAmount,
} from './due-calculation.js';
import type {
  ClientActivityItem,
  ClientDue,
  ClientDueReport,
  ClientDueService,
  CreateClientInput,
  CreateInvoiceInput,
  InvoiceDue,
  InvoiceListFilter,
  InvoiceWithDue,
  RecordReceiptInput,
  UpdateClientInput,
} from './types.js';

const VAT_PAYABLE_ACCOUNT_CODE = '2300';

function zero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

export class ClientDueServiceImpl implements ClientDueService {
  constructor(
    private readonly clients: ClientRepository = clientRepository,
    private readonly invoices: InvoiceRepository = invoiceRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly receiptUow: ReceiptUnitOfWork = receiptUnitOfWork,
    private readonly events: EventPublisher = eventBus,
    /** Appended last, deliberately, so no existing positional test
     * constructor call needs to change to keep compiling — only tests
     * that actually exercise a Deal-dependent path need to pass a fake. */
    private readonly deals: DealRepository = dealRepository,
  ) {}

  async createClient(input: CreateClientInput): Promise<Client> {
    if (!input.name.trim()) {
      throw new ValidationError('A client needs a name');
    }
    const client = await this.clients.create({
      id: generateId(),
      name: input.name,
      contactInfo: input.contactInfo,
      companyName: input.companyName,
      phone: input.phone,
      email: input.email,
      address: input.address,
      logoUrl: input.logoUrl,
      notes: input.notes,
    });
    this.events.publish(createEvent('client.created', { clientId: client.id, name: client.name }));
    return client;
  }

  /** Case-insensitive match against id/name/companyName/phone/email
   * (founder decision 2026-08-09) — not a general search endpoint. */
  async searchClients(query: string): Promise<Client[]> {
    return this.clients.search(query);
  }

  async listClients(includeArchived = false): Promise<Client[]> {
    return this.clients.findMany({ includeArchived });
  }

  async getClient(id: string): Promise<Client> {
    const client = await this.clients.findById(id);
    if (!client) {
      throw new NotFoundError(`Client ${id} does not exist`);
    }
    return client;
  }

  async updateClient(id: string, input: UpdateClientInput): Promise<Client> {
    const existing = await this.clients.findById(id);
    if (!existing) {
      throw new NotFoundError(`Client ${id} does not exist`);
    }
    const updated = await this.clients.update(id, {
      ...input,
      // Stamped only when this update actually touches notes — the only
      // "history" a single overwritable notes field can honestly offer
      // (schema.prisma's Client.notesUpdatedAt comment); consumed by the
      // live-derived Client Activity view below.
      ...(input.notes !== undefined ? { notesUpdatedAt: new Date() } : {}),
    });
    this.events.publish(
      createEvent('client.updated', { clientId: updated.id, name: updated.name }),
    );
    return updated;
  }

  async archiveClient(id: string): Promise<void> {
    const existing = await this.clients.findById(id);
    if (!existing) {
      throw new NotFoundError(`Client ${id} does not exist`);
    }
    await this.clients.archive(id);
    this.events.publish(createEvent('client.archived', { clientId: id }));
  }

  async createInvoice(input: CreateInvoiceInput): Promise<InvoiceWithDue> {
    const client = await this.clients.findById(input.clientId);
    if (!client) {
      throw new NotFoundError(`Client ${input.clientId} does not exist`);
    }
    if (client.archivedAt) {
      throw new ValidationError('Cannot invoice an archived client');
    }

    const deal = await this.deals.findById(input.dealId);
    if (!deal) {
      throw new NotFoundError(`Deal ${input.dealId} does not exist`);
    }
    if (deal.clientId !== input.clientId) {
      throw new ValidationError('The Deal does not belong to this Client');
    }
    if (deal.archivedAt) {
      throw new ValidationError('Cannot invoice an archived Deal');
    }

    if (input.lines.length === 0) {
      throw new ValidationError('An invoice needs at least one line');
    }
    for (const line of input.lines) {
      if (!line.description.trim()) {
        throw new ValidationError('Every invoice line needs a description');
      }
      if (Number(line.amount) <= 0) {
        throw new ValidationError('Every invoice line amount must be greater than zero');
      }
      const hasQuantity = line.quantity !== undefined && line.quantity !== '';
      const hasUnitPrice = line.unitPrice !== undefined && line.unitPrice !== '';
      if (hasQuantity !== hasUnitPrice) {
        throw new ValidationError(
          'An invoice line needs both quantity and unit price together, or neither',
        );
      }
      if (hasQuantity && hasUnitPrice) {
        const expected = new Prisma.Decimal(line.quantity!)
          .times(line.unitPrice!)
          .toDecimalPlaces(2);
        if (!expected.equals(new Prisma.Decimal(line.amount))) {
          throw new ValidationError(
            `Line amount (${line.amount}) does not equal quantity * unit price (${expected.toFixed(2)})`,
          );
        }
      }
    }
    if (input.vatExempt && !input.vatExemptReason?.trim()) {
      throw new ValidationError('A VAT-exempt invoice needs a reason (BR-15)');
    }

    const revenueAccount = await resolveAccountByCode(
      this.accounts,
      input.revenueAccountCode,
      'REVENUE',
    );

    const issueDate = input.issueDate ?? new Date();
    const dueDate = computeDueDate(issueDate);
    const subtotal = computeSubtotal(input.lines);
    const vatAmount = computeVatAmount(subtotal, input.vatExempt);

    const invoice = await this.invoices.create({
      id: generateId(),
      clientId: client.id,
      dealId: deal.id,
      revenueAccountId: revenueAccount.id,
      createdByFounderId: input.createdByFounderId,
      issueDate,
      dueDate,
      subtotal,
      vatExempt: input.vatExempt,
      vatExemptReason: input.vatExempt ? input.vatExemptReason : null,
      vatAmount,
      lines: input.lines.map((line) => ({
        id: generateId(),
        description: line.description,
        quantity: line.quantity || null,
        unitPrice: line.unitPrice || null,
        amount: line.amount,
      })),
    });

    this.events.publish(
      createEvent('invoice.created', {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        clientId: client.id,
        createdByFounderId: input.createdByFounderId,
      }),
    );

    const due = computeInvoiceDue(invoice, invoice.receipts, new Date());
    return { ...due, lines: invoice.lines, receipts: invoice.receipts };
  }

  async listInvoices(filter: InvoiceListFilter = {}): Promise<InvoiceDue[]> {
    const rows = await this.invoices.findMany(filter);
    const asOf = new Date();
    return rows.map((row) => computeInvoiceDue(row, row.receipts, asOf));
  }

  async getInvoice(id: string): Promise<InvoiceWithDue> {
    const invoice = await this.invoices.findById(id);
    if (!invoice) {
      throw new NotFoundError(`Invoice ${id} does not exist`);
    }
    const due = computeInvoiceDue(invoice, invoice.receipts, new Date());
    return { ...due, lines: invoice.lines, receipts: invoice.receipts };
  }

  async archiveInvoice(id: string): Promise<void> {
    const existing = await this.invoices.findById(id);
    if (!existing) {
      throw new NotFoundError(`Invoice ${id} does not exist`);
    }
    await this.invoices.archive(id);
    this.events.publish(createEvent('invoice.archived', { invoiceId: id }));
  }

  async recordReceipt(input: RecordReceiptInput): Promise<Receipt> {
    const invoice = await this.invoices.findById(input.invoiceId);
    if (!invoice) {
      throw new NotFoundError(`Invoice ${input.invoiceId} does not exist`);
    }
    if (invoice.archivedAt) {
      throw new ValidationError('Cannot record a receipt against an archived invoice');
    }

    const receiptAmount = new Prisma.Decimal(input.amount);
    if (!receiptAmount.greaterThan(0)) {
      throw new ValidationError('A receipt amount must be greater than zero');
    }

    const due = computeInvoiceDue(invoice, invoice.receipts, new Date());
    if (receiptAmount.greaterThan(due.outstandingAmount)) {
      throw new ValidationError(
        `Receipt amount (${receiptAmount.toFixed(2)}) exceeds the invoice's outstanding balance ` +
          `(${due.outstandingAmount.toFixed(2)})`,
      );
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.accounts,
      input.moneyAccountId,
    );

    const { revenuePortion, vatPortion } = splitReceiptAmount(receiptAmount, invoice);

    const vatPayableAccount = vatPortion.greaterThan(0)
      ? await this.accounts.getByCodeOrThrow(VAT_PAYABLE_ACCOUNT_CODE)
      : null;

    const receivedDate = input.receivedDate ?? new Date();
    let postedReferenceNumber = '';

    const receipt = await this.receiptUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'REVENUE',
        entryDate: receivedDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Client payment: invoice ${invoice.invoiceNumber}`,
        lines: [
          {
            accountId: moneyGLAccount.id,
            debit: receiptAmount,
            moneyAccountId: moneyAccount.id,
          },
          { accountId: invoice.revenueAccountId, credit: revenuePortion },
          ...(vatPayableAccount ? [{ accountId: vatPayableAccount.id, credit: vatPortion }] : []),
        ],
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.receiptRepository.create({
        id: generateId(),
        invoiceId: invoice.id,
        amount: receiptAmount,
        moneyAccountId: moneyAccount.id,
        receivedDate,
        method: input.method,
        note: input.note,
        journalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });
    });

    this.publishReceiptRecorded(invoice, receipt, postedReferenceNumber);
    return receipt;
  }

  /** Best-effort, post-commit only (same rule as JournalPostingService's
   * own publishPosted) — recordReceipt's transaction has already
   * committed by the time this runs, so a publishing problem can never
   * roll back a receipt that already succeeded. Mirrors journal.reverse()'s
   * own responsibility for its composed write's events, since
   * postWithinTransaction itself never publishes anything on its own —
   * journal.posted is republished here so Dashboard/Timeline/Audit Trail
   * see this entry exactly like any other normal posting. */
  private publishReceiptRecorded(
    invoice: InvoiceWithReceipts,
    receipt: Receipt,
    referenceNumber: string,
  ): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: receipt.journalEntryId,
          referenceNumber,
          entryType: 'REVENUE',
          createdByFounderId: receipt.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('client.receiptRecorded', {
          receiptId: receipt.id,
          invoiceId: invoice.id,
          clientId: invoice.clientId,
          journalEntryId: receipt.journalEntryId,
          amount: receipt.amount.toFixed(2),
          recordedByFounderId: receipt.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other
      // post-commit publisher in this codebase.
    }
  }

  /** Live-derived Client History (founder decision 2026-08-09) — merges
   * Deal/Invoice/Receipt/Client.notesUpdatedAt timestamps already in the
   * database into one sorted feed. Never persisted, never a second data
   * store — Architecture TL-01's global Timeline is untouched. */
  async getClientActivity(clientId: string): Promise<ClientActivityItem[]> {
    const client = await this.clients.findById(clientId);
    if (!client) {
      throw new NotFoundError(`Client ${clientId} does not exist`);
    }

    const [deals, invoices] = await Promise.all([
      this.deals.findMany({ clientId, includeArchived: true }),
      this.invoices.findMany({ clientId, includeArchived: true }),
    ]);

    const items: ClientActivityItem[] = [];

    for (const deal of deals) {
      items.push({
        type: 'DEAL_CREATED',
        occurredAt: deal.createdAt,
        summary: `Deal created: ${deal.title}`,
        dealId: deal.id,
      });
      if (deal.completedAt) {
        items.push({
          type: 'DEAL_COMPLETED',
          occurredAt: deal.completedAt,
          summary: `Deal completed: ${deal.title}`,
          dealId: deal.id,
        });
      }
    }

    for (const invoice of invoices) {
      items.push({
        type: 'INVOICE_CREATED',
        occurredAt: invoice.createdAt,
        summary: `Invoice ${invoice.invoiceNumber} created`,
        invoiceId: invoice.id,
        dealId: invoice.dealId ?? undefined,
      });

      // Sorted and stamped by `createdAt` (real timestamp precision), not
      // `receivedDate` (a date-only accounting field, always midnight) --
      // mixing the two would make same-day receipts sort as if they
      // happened before the Deal/Invoice that created them, since a
      // `createdAt` timestamp later the same day is chronologically after
      // midnight but a naive occurredAt-by-receivedDate comparison would
      // rank it earlier. This activity feed narrates real event order,
      // never the accounting date.
      const sortedReceipts = [...invoice.receipts].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      );
      const totalAmount = invoice.subtotal.plus(invoice.vatAmount);
      let cumulative = zero();
      let paidAt: Date | null = null;
      for (const receipt of sortedReceipts) {
        items.push({
          type: 'PAYMENT_RECEIVED',
          occurredAt: receipt.createdAt,
          summary: `Payment received: ${receipt.amount.toFixed(2)} on invoice ${invoice.invoiceNumber}`,
          invoiceId: invoice.id,
          receiptId: receipt.id,
        });
        cumulative = cumulative.plus(receipt.amount);
        if (!paidAt && cumulative.greaterThanOrEqualTo(totalAmount)) {
          paidAt = receipt.createdAt;
        }
      }
      if (paidAt) {
        items.push({
          type: 'INVOICE_PAID',
          occurredAt: paidAt,
          summary: `Invoice ${invoice.invoiceNumber} paid in full`,
          invoiceId: invoice.id,
        });
      }
    }

    if (client.notes && client.notesUpdatedAt) {
      items.push({
        type: 'NOTE_UPDATED',
        occurredAt: client.notesUpdatedAt,
        summary: client.notes.length > 120 ? `${client.notes.slice(0, 120)}…` : client.notes,
      });
    }

    return items.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  }

  async getClientDueReport(): Promise<ClientDueReport> {
    const [clients, invoiceRows] = await Promise.all([
      this.clients.findMany(),
      this.invoices.findMany(),
    ]);
    const asOf = new Date();
    const allDues = invoiceRows.map((row) => computeInvoiceDue(row, row.receipts, asOf));

    const clientDues: ClientDue[] = clients.map((client) => {
      const dues = allDues.filter((due) => due.invoice.clientId === client.id);
      const totalDue = dues.reduce(
        (sum, due) =>
          due.outstandingAmount.greaterThan(0) ? sum.plus(due.outstandingAmount) : sum,
        zero(),
      );
      return { client, totalDue, invoices: dues };
    });

    const companyTotalDue = clientDues.reduce((sum, c) => sum.plus(c.totalDue), zero());
    const overdueTotal = allDues.reduce(
      (sum, due) => (due.overdue ? sum.plus(due.outstandingAmount) : sum),
      zero(),
    );
    const aging = buildAgingBuckets(allDues, asOf);

    return { companyTotalDue, overdueTotal, aging, clients: clientDues };
  }
}

export const clientDueService = new ClientDueServiceImpl();
