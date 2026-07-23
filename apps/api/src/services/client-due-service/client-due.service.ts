import { Prisma, type Client, type Receipt } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { clientRepository } from '../../repositories/client-repository/client.repository.js';
import type { ClientRepository } from '../../repositories/client-repository/types.js';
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
  ) {}

  async createClient(input: CreateClientInput): Promise<Client> {
    if (!input.name.trim()) {
      throw new ValidationError('A client needs a name');
    }
    const client = await this.clients.create({
      id: generateId(),
      name: input.name,
      contactInfo: input.contactInfo,
    });
    this.events.publish(createEvent('client.created', { clientId: client.id, name: client.name }));
    return client;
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
    const updated = await this.clients.update(id, input);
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
