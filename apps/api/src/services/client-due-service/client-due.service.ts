import { Prisma, type Account, type Client, type CreditNote, type Receipt } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { clientRepository } from '../../repositories/client-repository/client.repository.js';
import type { ClientRepository } from '../../repositories/client-repository/types.js';
import { creditNoteUnitOfWork } from '../../repositories/credit-note-unit-of-work/credit-note-unit-of-work.js';
import type { CreditNoteUnitOfWork } from '../../repositories/credit-note-unit-of-work/types.js';
import { dealRepository } from '../../repositories/deal-repository/deal.repository.js';
import type { DealRepository } from '../../repositories/deal-repository/types.js';
import { invoiceRepository } from '../../repositories/invoice-repository/invoice.repository.js';
import type {
  InvoiceRepository,
  InvoiceWithDetails,
  InvoiceWithReceipts,
} from '../../repositories/invoice-repository/types.js';
import { invoiceUnitOfWork } from '../../repositories/invoice-unit-of-work/invoice-unit-of-work.js';
import type { InvoiceUnitOfWork } from '../../repositories/invoice-unit-of-work/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { receiptUnitOfWork } from '../../repositories/receipt-unit-of-work/receipt-unit-of-work.js';
import type { ReceiptUnitOfWork } from '../../repositories/receipt-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { formatTaka } from '../shared/error-copy.js';
// FR-210 IS NOW CLOSED HERE. There is deliberately no tax import in this
// file: no rate, no module, not even the module's interface. `createInvoice`
// is HANDED a tax amount (`CreateInvoiceInput.taxAmount`) and stores it.
// The import that used to sit here — `salesTaxRate` from
// `config/tax-policy.ts` — is gone along with the file, which existed only
// to hold the rate until M22 could take it.
import {
  CREDIT_NOTE_ACCOUNT_ROLE,
  CREDIT_NOTE_ENTRY_TYPE,
  buildCreditNoteLines,
  buildInvoiceIssueLines,
  buildReceiptSettlementLines,
} from './accrual-posting.js';
import { buildAgingBuckets, computeDueDate, computeSubtotal } from './due-calculation.js';
import { computeInvoiceSettlement } from './settlement.js';
import type {
  ClientActivityItem,
  ClientDue,
  ClientDueReport,
  ClientDueService,
  CreateClientInput,
  CreateInvoiceInput,
  InvoiceDue,
  CreateInvoiceResult,
  InvoiceListFilter,
  InvoiceWithDue,
  PostingWarning,
  ReceiptAllocationInput,
  RecordCreditNoteInput,
  RecordReceiptInput,
  UpdateClientInput,
} from './types.js';

/**
 * `undefined` (leave alone) and `null` (no limit agreed) are different
 * instructions and must stay different all the way down — collapsing them
 * would make "clear this client's limit" indistinguishable from "do not
 * touch it". Mirrors the identical helper in vendor-due.service.ts.
 */
function normaliseCreditLimit(value: string | null | undefined): Prisma.Decimal | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Prisma.Decimal(value);
}

function zero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

export class ClientDueServiceImpl implements ClientDueService {
  constructor(
    private readonly clients: ClientRepository = clientRepository,
    private readonly invoices: InvoiceRepository = invoiceRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly receiptUow: ReceiptUnitOfWork = receiptUnitOfWork,
    private readonly events: EventPublisher = eventBus,
    /** Appended last, deliberately, so no existing positional test
     * constructor call needs to change to keep compiling — only tests
     * that actually exercise a Deal-dependent path need to pass a fake. */
    private readonly deals: DealRepository = dealRepository,
    /** Both appended by the accrual conversion, following the same
     * append-only convention: issuing an invoice and issuing a credit note
     * are each a new composed atomic write (row + its journal entry), so
     * each gets its own narrowly-scoped unit of work rather than widening
     * the Receipt one. */
    private readonly invoiceUow: InvoiceUnitOfWork = invoiceUnitOfWork,
    private readonly creditNoteUow: CreditNoteUnitOfWork = creditNoteUnitOfWork,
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
      // FR-70. Omitting each means a different thing: no `paymentTermDays`
      // takes the column default of 15, while no `creditLimit` leaves it
      // NULL — no limit agreed, which is not a limit of zero.
      paymentTermDays: input.paymentTermDays,
      creditLimit: normaliseCreditLimit(input.creditLimit),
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
      ...(input.creditLimit !== undefined
        ? { creditLimit: normaliseCreditLimit(input.creditLimit) }
        : {}),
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

  async createInvoice(input: CreateInvoiceInput): Promise<CreateInvoiceResult> {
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
            `This line says ${formatTaka(line.amount)}, but the quantity times the unit price ` +
              `comes to ${formatTaka(expected.toFixed(2))}. Fix the amount or the figures ` +
              'behind it.',
          );
        }
      }
    }
    if (input.vatExempt && !input.vatExemptReason?.trim()) {
      throw new ValidationError(
        'Say why this invoice has no VAT on it. The reason is kept with the invoice so it can ' +
          'be explained later.',
        { rule: 'BR-15' },
      );
    }

    const revenueAccount = await resolveAccountByCode(
      this.accounts,
      input.revenueAccountCode,
      'REVENUE',
    );

    // Per-line revenue categories (Phase 3.4). Each DISTINCT code is
    // resolved once, not once per line — an invoice with twenty lines
    // against two categories makes two lookups. A line that names no code
    // of its own falls back to the invoice's account, which is the V1
    // shape and stays the default.
    const perLineAccounts = await this.resolveLineRevenueAccounts(input);

    const issueDate = input.issueDate ?? new Date();
    // FR-70 — the CLIENT's agreed terms, not a system-wide 15 (BR-10's new
    // meaning; see `computeDueDate`). `client` is already loaded above, so
    // this costs no extra read. The column is NOT NULL with a default of
    // 15, so a client nobody has configured produces exactly the date this
    // line produced before the column existed.
    const dueDate = computeDueDate(issueDate, client.paymentTermDays);
    const subtotal = computeSubtotal(input.lines);
    // THE M22 SEAM, NOW CLOSED (FR-210/FR-211/FR-213). The tax module
    // computed this amount and the caller handed it in; this service does
    // not know a rate, does not know what "VAT" is, and does not branch on
    // `vatExempt` to compute — an exempt supply simply arrives as 0.00.
    //
    // `vatExempt`/`vatExemptReason` are still stored, because BR-15 requires
    // the reason to be ON RECORD. Storing a founder's declaration and
    // computing from it are different things, and only the second one was
    // ever a jurisdiction rule.
    //
    // The prediction the old comment made held exactly: nothing downstream
    // moved. `buildInvoiceIssueLines` took the amount already,
    // `Invoice.vatAmount` stored it already, and no posting rule changed.
    const vatAmount = new Prisma.Decimal(input.taxAmount);
    // The one check the core keeps, and it is not a tax rule: a negative
    // tax would credit TAX_PAYABLE the wrong way and still balance, so it
    // must be impossible to post rather than merely unlikely. What the
    // amount SHOULD be is the module's business; that it is a well-formed
    // amount at all is this gateway's.
    if (vatAmount.isNegative()) {
      throw new ValidationError('An invoice tax amount cannot be negative');
    }

    // Both by ROLE, never by code (R-11/TR-COA-01). TAX_PAYABLE is
    // resolved only when there is actually VAT to split off, so a business
    // that charges none never depends on that role being bound.
    const receivableAccount = await this.resolver.resolve('ACCOUNTS_RECEIVABLE');
    const taxPayableAccount = vatAmount.greaterThan(0)
      ? await this.resolver.resolve('TAX_PAYABLE')
      : null;

    const lineData = input.lines.map((line) => ({
      id: generateId(),
      description: line.description,
      quantity: line.quantity || null,
      unitPrice: line.unitPrice || null,
      amount: line.amount,
      revenueAccountId: line.revenueAccountCode
        ? perLineAccounts.get(line.revenueAccountCode)!.id
        : null,
    }));

    // Generated up front so the entry can carry `sourceId` (FR-46) even
    // though the entry is posted BEFORE the invoice row exists — the same
    // order Receipt already uses, and the reason `journalEntryId` is
    // written at creation rather than by a later update.
    const invoiceId = generateId();
    let postedReferenceNumber = '';

    // FR-70 — the credit-limit snapshot, taken BEFORE the write so the
    // figures it records are the ones the founder is warned about.
    const creditCheck = await this.assessCreditLimit(client, subtotal.plus(vatAmount));

    const invoice = await this.invoiceUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'REVENUE',
        entryDate: issueDate,
        createdByFounderId: input.createdByFounderId,
        // The invoice number cannot appear here: Trigger 8 assigns it when
        // the row below is inserted, which is after this entry exists. The
        // link runs the other way — sourceType/sourceId name the invoice,
        // and Invoice.journalEntryId names this entry.
        reason: `Invoice issued to ${client.name}`,
        sourceType: 'INVOICE',
        sourceId: invoiceId,
        lines: buildInvoiceIssueLines(
          lineData.map((line) => ({
            amount: new Prisma.Decimal(line.amount),
            revenueAccountId: line.revenueAccountId ?? revenueAccount.id,
          })),
          vatAmount,
          {
            receivableAccountId: receivableAccount.id,
            taxPayableAccountId: taxPayableAccount?.id ?? null,
          },
        ),
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.invoiceRepository.create({
        id: invoiceId,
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
        journalEntryId: entry.id,
        // All three or none — the DB enforces it. `assessCreditLimit`
        // returns nulls together when no limit was agreed.
        creditLimitAtIssue: creditCheck.creditLimitAtIssue,
        outstandingAfterIssue: creditCheck.outstandingAfterIssue,
        creditLimitOverage: creditCheck.creditLimitOverage,
        lines: lineData,
      });
    });

    this.publishInvoiceIssued(invoice, postedReferenceNumber);

    const due = computeInvoiceSettlement(invoice, new Date());
    return {
      created: { ...due, lines: invoice.lines, receipts: invoice.receipts },
      warnings: creditCheck.warnings,
    };
  }

  /**
   * What the client's credit limit says about an invoice about to be
   * raised — the snapshot to store, and the warning to show.
   *
   * ── It warns; it cannot refuse ─────────────────────────────────────
   *
   * Ruled 2026-08-17. A credit limit is a POLICY, not a physical
   * impossibility: BR-19's money floor refuses because the cash genuinely
   * is not there, whereas a customer going over their limit is a business
   * judgement and the sale actually happened. A system that will not record
   * something that occurred pushes the user to record it wrongly somewhere
   * else, and that workaround is what corrupts books. Nothing in this
   * method throws.
   *
   * ── Why the extra read is free for almost everybody ────────────────
   *
   * `creditLimit` is nullable and means "no limit agreed", which is the
   * common case. When it is null this returns immediately, so no invoice
   * for a client without a limit pays for a second query.
   *
   * ── A race that is deliberately not closed ─────────────────────────
   *
   * Two invoices raised concurrently for the same client each read the
   * balance before the other commits, so both could report the same
   * headroom. That is accepted rather than serialised: this is a warning,
   * not a control, and the worst outcome is a founder being told about a
   * breach one invoice later. Locking a client's whole invoice history to
   * sharpen an advisory message would cost far more than it protects.
   */
  private async assessCreditLimit(
    client: Client,
    invoiceTotal: Prisma.Decimal,
  ): Promise<{
    creditLimitAtIssue: Prisma.Decimal | null;
    outstandingAfterIssue: Prisma.Decimal | null;
    creditLimitOverage: Prisma.Decimal | null;
    warnings: PostingWarning[];
  }> {
    if (client.creditLimit === null) {
      // NOT a zero limit. All three null records "no limit was agreed",
      // which must stay distinguishable from "a limit applied and was
      // respected" — see the Invoice schema comment.
      return {
        creditLimitAtIssue: null,
        outstandingAfterIssue: null,
        creditLimitOverage: null,
        warnings: [],
      };
    }

    const existing = await this.invoices.findMany({ clientId: client.id });
    const asOf = new Date();
    const outstandingBefore = existing.reduce((sum, row) => {
      const outstanding = computeInvoiceSettlement(row, asOf).outstandingAmount;
      return outstanding.greaterThan(0) ? sum.plus(outstanding) : sum;
    }, zero());
    const outstandingAfterIssue = outstandingBefore.plus(invoiceTotal);

    // Floored at zero: an invoice comfortably inside its limit has an
    // overage of nothing, not of "minus the headroom".
    const overage = Prisma.Decimal.max(zero(), outstandingAfterIssue.minus(client.creditLimit));

    const warnings: PostingWarning[] = overage.greaterThan(0)
      ? [
          {
            code: 'CREDIT_LIMIT_EXCEEDED',
            message:
              `${client.name} now owes ${formatTaka(outstandingAfterIssue.toFixed(2))}, which is ` +
              `${formatTaka(overage.toFixed(2))} more than the ` +
              `${formatTaka(client.creditLimit.toFixed(2))} limit agreed with them. The invoice ` +
              'has been recorded — this is for you to know about, not something to fix.',
            details: {
              clientId: client.id,
              creditLimit: client.creditLimit.toFixed(2),
              outstandingAfter: outstandingAfterIssue.toFixed(2),
              overage: overage.toFixed(2),
            },
          },
        ]
      : [];

    return {
      creditLimitAtIssue: client.creditLimit,
      outstandingAfterIssue,
      creditLimitOverage: overage,
      warnings,
    };
  }

  /** Resolves each DISTINCT per-line revenue code once, and verifies each
   * is really a REVENUE account (resolveAccountByCode's own check) — a
   * founder picking a category by code is exactly the by-code lookup R-11
   * permits, unlike the AR/VAT accounts the ENGINE finds for itself. */
  private async resolveLineRevenueAccounts(
    input: CreateInvoiceInput,
  ): Promise<Map<string, Account>> {
    const codes = [
      ...new Set(
        input.lines.flatMap((line) => (line.revenueAccountCode ? [line.revenueAccountCode] : [])),
      ),
    ];
    const resolved = new Map<string, Account>();
    for (const code of codes) {
      resolved.set(code, await resolveAccountByCode(this.accounts, code, 'REVENUE'));
    }
    return resolved;
  }

  /** Best-effort, post-commit only — same rule as every other publisher in
   * this codebase. `journal.posted` is republished here because
   * postWithinTransaction never publishes anything itself, so without this
   * the Dashboard, Timeline and Audit Trail would never see the single
   * most important entry the system now posts. */
  private publishInvoiceIssued(invoice: InvoiceWithDetails, referenceNumber: string): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: invoice.journalEntryId!,
          referenceNumber,
          entryType: 'REVENUE',
          createdByFounderId: invoice.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('invoice.created', {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          clientId: invoice.clientId,
          createdByFounderId: invoice.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }

  async listInvoices(filter: InvoiceListFilter = {}): Promise<InvoiceDue[]> {
    const rows = await this.invoices.findMany(filter);
    const asOf = new Date();
    return rows.map((row) => computeInvoiceSettlement(row, asOf));
  }

  async getInvoice(id: string): Promise<InvoiceWithDue> {
    const invoice = await this.invoices.findById(id);
    if (!invoice) {
      throw new NotFoundError(`Invoice ${id} does not exist`);
    }
    const due = computeInvoiceSettlement(invoice, new Date());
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

  /**
   * A CUSTOMER PAYS — debit the money location, credit Accounts
   * Receivable.
   *
   * This method used to post REVENUE, and that was the cash-basis defect
   * (AUD-03/C-05) at its sharpest: the sale had already happened, so
   * recognizing revenue again when the money arrived counted it twice.
   * A payment is not a sale (AC-106) — it converts a receivable into cash
   * and nothing else. The P&L does not move here at all.
   */
  async recordReceipt(input: RecordReceiptInput): Promise<Receipt> {
    const invoice = await this.invoices.findById(input.invoiceId);
    if (!invoice) {
      throw new NotFoundError(`Invoice ${input.invoiceId} does not exist`);
    }

    const receiptAmount = new Prisma.Decimal(input.amount);
    if (!receiptAmount.greaterThan(0)) {
      throw new ValidationError('A receipt amount must be greater than zero');
    }

    await this.validateReceiptAllocations(invoice, receiptAmount, input);

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    const receivableAccount = await this.resolver.resolve('ACCOUNTS_RECEIVABLE');

    const receivedDate = input.receivedDate ?? new Date();
    const receiptId = generateId();
    let postedReferenceNumber = '';

    const receipt = await this.receiptUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        // Not REVENUE any more, and deliberately: no revenue is recognized
        // here. An asset (the receivable) becomes another asset (cash) —
        // TRANSFER is the only entry type in the enum that says that
        // truthfully, and the Timeline's plain-language wording for it
        // ("Money moved") is exactly right for a settlement.
        entryType: 'TRANSFER',
        entryDate: receivedDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Client payment: invoice ${invoice.invoiceNumber}`,
        sourceType: 'RECEIPT',
        sourceId: receiptId,
        lines: buildReceiptSettlementLines(
          receiptAmount,
          moneyGLAccount.id,
          moneyAccount.id,
          receivableAccount.id,
        ),
      });
      postedReferenceNumber = entry.referenceNumber;

      const created = await ctx.receiptRepository.create({
        id: receiptId,
        invoiceId: invoice.id,
        amount: receiptAmount,
        moneyAccountId: moneyAccount.id,
        receivedDate,
        method: input.method,
        note: input.note,
        journalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });

      // Written only when the caller actually spread this receipt across
      // invoices. A single-invoice receipt gets NO allocation rows at all,
      // which is what keeps `Receipt.invoiceId` authoritative for it and
      // means nothing pre-existing needs migrating (schema.prisma's
      // allocation-section comment).
      for (const allocation of input.allocations ?? []) {
        await ctx.receiptAllocationRepository.create({
          id: generateId(),
          receiptId,
          invoiceId: allocation.invoiceId,
          amountApplied: new Prisma.Decimal(allocation.amount),
        });
      }

      return created;
    });

    this.publishReceiptRecorded(invoice, receipt, postedReferenceNumber);
    return receipt;
  }

  /**
   * Validates what this receipt settles. Works over an explicit list —
   * one entry per invoice, synthesized for the single-invoice case so
   * there is one shape to reason about rather than two branches.
   *
   * The invariants, and why each exists:
   *   - every invoice must have been ISSUED to the ledger. Crediting
   *     Accounts Receivable for an invoice that never debited it would
   *     drive AR negative and silently corrupt the Balance Sheet — the
   *     exact failure this whole conversion exists to end.
   *   - no allocation may exceed its invoice's outstanding balance, which
   *     is now settlement-aware: a partly written-off invoice owes less
   *     than "total minus receipts" would suggest.
   *   - the allocations must sum to EXACTLY the receipt amount. The stated
   *     rule is "sum to no more than the receipt amount", and that is the
   *     first check; the equality check is the second, because the entry
   *     credits Accounts Receivable for the FULL amount received, so an
   *     unallocated remainder would be a credit belonging to no invoice.
   */
  private async validateReceiptAllocations(
    anchor: InvoiceWithDetails,
    receiptAmount: Prisma.Decimal,
    input: RecordReceiptInput,
  ): Promise<void> {
    const requested: ReceiptAllocationInput[] =
      input.allocations && input.allocations.length > 0
        ? input.allocations
        : [{ invoiceId: anchor.id, amount: receiptAmount.toFixed(2) }];

    const seen = new Set<string>();
    let total = zero();
    for (const allocation of requested) {
      if (seen.has(allocation.invoiceId)) {
        throw new ValidationError(
          `Invoice ${allocation.invoiceId} appears twice in this receipt's allocations — ` +
            'combine them into one line',
        );
      }
      seen.add(allocation.invoiceId);

      const amount = new Prisma.Decimal(allocation.amount);
      if (!amount.greaterThan(0)) {
        throw new ValidationError('Every allocated amount must be greater than zero');
      }
      total = total.plus(amount);

      const invoice =
        allocation.invoiceId === anchor.id
          ? anchor
          : await this.invoices.findById(allocation.invoiceId);
      if (!invoice) {
        throw new NotFoundError(`Invoice ${allocation.invoiceId} does not exist`);
      }
      if (invoice.archivedAt) {
        throw new ValidationError('Cannot record a receipt against an archived invoice');
      }
      if (!invoice.journalEntryId) {
        throw new ValidationError(
          `Invoice ${invoice.invoiceNumber} was never recorded in your books, so there is no ` +
            'amount owed against it to settle. It dates from before this business started ' +
            'tracking what customers owe. Ask for it to be brought in before settling it.',
        );
      }

      const due = computeInvoiceSettlement(invoice, new Date());
      if (amount.greaterThan(due.outstandingAmount)) {
        throw new ValidationError(
          `You put ${formatTaka(amount.toFixed(2))} against invoice ${invoice.invoiceNumber}, ` +
            `but only ${formatTaka(due.outstandingAmount.toFixed(2))} is still owed on it. ` +
            'Lower the amount, or put the rest against another invoice.',
        );
      }
    }

    if (total.greaterThan(receiptAmount)) {
      throw new ValidationError(
        `You have shared out ${formatTaka(total.toFixed(2))} across the invoices, which is ` +
          `${formatTaka(total.minus(receiptAmount).toFixed(2))} more than the ` +
          `${formatTaka(receiptAmount.toFixed(2))} received. Lower one of the amounts.`,
      );
    }
    if (!total.equals(receiptAmount)) {
      throw new ValidationError(
        `You have shared out ${formatTaka(total.toFixed(2))} of a ` +
          `${formatTaka(receiptAmount.toFixed(2))} receipt — ` +
          `${formatTaka(receiptAmount.minus(total).toFixed(2))} is still unassigned. Every taka ` +
          'received reduces what a customer owes, so all of it has to be put against an invoice.',
      );
    }
  }

  /**
   * A CREDIT NOTE — debit Bad Debt Expense (a write-off), Sales Returns, or
   * Sales Discounts; credit Accounts Receivable (FR-74, FR-77, AC-105a,
   * AC-109). No cash moves and no money location is touched: the customer
   * simply owes less than they did.
   */
  async recordCreditNote(input: RecordCreditNoteInput): Promise<CreditNote> {
    const invoice = await this.invoices.findById(input.invoiceId);
    if (!invoice) {
      throw new NotFoundError(`Invoice ${input.invoiceId} does not exist`);
    }
    if (invoice.archivedAt) {
      throw new ValidationError(
        'This invoice is archived, so it cannot be reduced. Restore it first if you need to ' +
          'change what the customer owes.',
      );
    }
    if (!invoice.journalEntryId) {
      throw new ValidationError(
        `Invoice ${invoice.invoiceNumber} was never recorded in your books, so there is no ` +
          'amount owed against it to reduce. It dates from before this business started ' +
          'tracking what customers owe. Ask for it to be brought in first.',
      );
    }
    if (!input.reason.trim()) {
      throw new ValidationError(
        'A credit note needs a reason — a write-off with none stated is the first thing an ' +
          'auditor asks about',
      );
    }

    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('A credit note amount must be greater than zero');
    }

    const due = computeInvoiceSettlement(invoice, new Date());
    if (amount.greaterThan(due.outstandingAmount)) {
      throw new ValidationError(
        `This credit note is ${formatTaka(amount.toFixed(2))}, but only ` +
          `${formatTaka(due.outstandingAmount.toFixed(2))} is still owed on invoice ` +
          `${invoice.invoiceNumber}. Lower the amount to that or less.`,
      );
    }

    // By role, never by code (R-11) — the account depends on WHY the debt
    // is being cancelled, and accrual-posting.ts owns that mapping.
    const contraAccount = await this.resolver.resolve(CREDIT_NOTE_ACCOUNT_ROLE[input.kind]);
    const receivableAccount = await this.resolver.resolve('ACCOUNTS_RECEIVABLE');

    const noteDate = input.noteDate ?? new Date();
    const creditNoteId = generateId();
    let postedReferenceNumber = '';

    const creditNote = await this.creditNoteUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: CREDIT_NOTE_ENTRY_TYPE[input.kind],
        entryDate: noteDate,
        createdByFounderId: input.createdByFounderId,
        reason: `${input.kind} on invoice ${invoice.invoiceNumber}: ${input.reason}`,
        sourceType: 'CREDIT_NOTE',
        sourceId: creditNoteId,
        lines: buildCreditNoteLines(amount, contraAccount.id, receivableAccount.id),
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.creditNoteRepository.create({
        id: creditNoteId,
        invoiceId: invoice.id,
        noteDate,
        amount,
        kind: input.kind,
        reason: input.reason,
        journalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });
    });

    // Only `journal.posted` — there is no credit-note event in the
    // catalog, and inventing one here would be a second, redundant channel
    // for something the Timeline and Audit Trail already see through the
    // entry itself.
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: creditNote.journalEntryId,
          referenceNumber: postedReferenceNumber,
          entryType: CREDIT_NOTE_ENTRY_TYPE[input.kind],
          createdByFounderId: creditNote.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }

    return creditNote;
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
          // TRANSFER, matching what was actually posted — see recordReceipt
          // for why a customer payment is no longer a REVENUE entry.
          entryType: 'TRANSFER',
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

  /**
   * AR due and aging, optionally AS AT a past date (DU-02).
   *
   * `asOf` defaults to now, so every existing caller is unchanged. Given a
   * date, the report answers "what was owed, and how old was it, on that
   * day" — which is what a period-end pack needs and what this could not
   * previously produce. The Accountant Pack shipped a caveat saying its
   * aging figures were dated today rather than at period end; this is the
   * gap that caveat was describing.
   *
   * Two filters make it an AS-AT report rather than today's report with an
   * old date on it, and both are required — either one alone gives a figure
   * that is wrong in a way nothing on the page reveals:
   *
   *   1. An invoice ISSUED AFTER `asOf` did not exist yet and is excluded
   *      entirely. Leaving it in overstates what was owed, and lands it in
   *      the "current" bucket because its due date is still in the future.
   *   2. A settlement DATED AFTER `asOf` had not happened yet and is not
   *      counted — see `computeInvoiceSettlement`'s `settledUpTo`. Leaving
   *      it in understates what was owed by exactly the amount collected
   *      since, which is the more dangerous direction: the report looks
   *      healthier than the period actually was.
   */
  async getClientDueReport(asOf: Date = new Date()): Promise<ClientDueReport> {
    const [clients, invoiceRows] = await Promise.all([
      this.clients.findMany(),
      this.invoices.findMany(),
    ]);
    const allDues = invoiceRows
      .filter((row) => row.issueDate.getTime() <= asOf.getTime())
      .map((row) => computeInvoiceSettlement(row, asOf, { settledUpTo: asOf }));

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
