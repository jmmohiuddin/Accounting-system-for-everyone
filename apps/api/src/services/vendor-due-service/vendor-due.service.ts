import { Prisma, type Payment, type Vendor, type VendorCreditNote } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { vendorRepository } from '../../repositories/vendor-repository/vendor.repository.js';
import type { VendorRepository } from '../../repositories/vendor-repository/types.js';
import { billRepository } from '../../repositories/bill-repository/bill.repository.js';
import type {
  BillRepository,
  BillWithDetails,
  BillWithPayments,
} from '../../repositories/bill-repository/types.js';
import { billUnitOfWork } from '../../repositories/bill-unit-of-work/bill-unit-of-work.js';
import type { BillUnitOfWork } from '../../repositories/bill-unit-of-work/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { paymentUnitOfWork } from '../../repositories/payment-unit-of-work/payment-unit-of-work.js';
import type { PaymentUnitOfWork } from '../../repositories/payment-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { formatTaka } from '../shared/error-copy.js';
import {
  VENDOR_CREDIT_NOTE_ACCOUNT_ROLE,
  VENDOR_CREDIT_NOTE_ENTRY_TYPE,
  buildBillRecordLines,
  buildPaymentSettlementLines,
  buildVendorCreditNoteLines,
} from './accrual-posting.js';
import { buildAgingBuckets, computeSubtotal } from './due-calculation.js';
import { vendorCreditNoteUnitOfWork } from '../../repositories/vendor-credit-note-unit-of-work/vendor-credit-note-unit-of-work.js';
import type { VendorCreditNoteUnitOfWork } from '../../repositories/vendor-credit-note-unit-of-work/types.js';
// From the SHARED due module, not from Client Due: the due-date arithmetic
// is identical for an invoice and a bill, and it lives in one place so the
// two can never drift (FR-70).
import { computeDueDate } from '../due-tracking/due-calculation.js';
import { computeBillSettlement } from './settlement.js';
import type {
  BillDue,
  BillListFilter,
  BillWithDue,
  CreateBillInput,
  CreateVendorInput,
  PaymentAllocationInput,
  RecordPaymentInput,
  RecordVendorCreditNoteInput,
  UpdateVendorInput,
  VendorDue,
  VendorDueReport,
  VendorDueService,
} from './types.js';

/**
 * `undefined` (leave alone) and `null` (no limit agreed) are different
 * instructions and must stay different all the way down — collapsing them
 * would make "clear this vendor's limit" indistinguishable from "do not
 * touch it". Everything else becomes a Decimal here rather than at the
 * repository, so the string never reaches Prisma untyped.
 */
function normaliseCreditLimit(value: string | null | undefined): Prisma.Decimal | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Prisma.Decimal(value);
}

function zero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

export class VendorDueServiceImpl implements VendorDueService {
  constructor(
    private readonly vendors: VendorRepository = vendorRepository,
    private readonly bills: BillRepository = billRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly paymentUow: PaymentUnitOfWork = paymentUnitOfWork,
    private readonly events: EventPublisher = eventBus,
    /** Appended last, following the same convention Client Due uses, so no
     * existing positional test constructor call needs to change: recording
     * a bill became a composed atomic write (the row plus its journal
     * entry) with the accrual conversion, and gets its own narrowly-scoped
     * unit of work rather than widening the Payment one. */
    private readonly billUow: BillUnitOfWork = billUnitOfWork,
    /** Appended for the same reason as `billUow`: recording a vendor
     * credit note (FR-87) is its own composed atomic write. */
    private readonly vendorCreditNoteUow: VendorCreditNoteUnitOfWork = vendorCreditNoteUnitOfWork,
  ) {}

  async createVendor(input: CreateVendorInput): Promise<Vendor> {
    if (!input.name.trim()) {
      throw new ValidationError('A vendor needs a name');
    }
    const vendor = await this.vendors.create({
      id: generateId(),
      name: input.name,
      contactInfo: input.contactInfo,
      // FR-80 parity — the six a Client has carried since 2026-08-09.
      companyName: input.companyName,
      phone: input.phone,
      email: input.email,
      address: input.address,
      logoUrl: input.logoUrl,
      notes: input.notes,
      // FR-70. Both omitted deliberately mean different things: no
      // `paymentTermDays` takes the column default of 15, while no
      // `creditLimit` leaves it NULL — no limit agreed, which is not a
      // limit of zero.
      paymentTermDays: input.paymentTermDays,
      creditLimit: normaliseCreditLimit(input.creditLimit),
    });
    this.events.publish(createEvent('vendor.created', { vendorId: vendor.id, name: vendor.name }));
    return vendor;
  }

  async listVendors(includeArchived = false): Promise<Vendor[]> {
    return this.vendors.findMany({ includeArchived });
  }

  async getVendor(id: string): Promise<Vendor> {
    const vendor = await this.vendors.findById(id);
    if (!vendor) {
      throw new NotFoundError(`Vendor ${id} does not exist`);
    }
    return vendor;
  }

  async updateVendor(id: string, input: UpdateVendorInput): Promise<Vendor> {
    const existing = await this.vendors.findById(id);
    if (!existing) {
      throw new NotFoundError(`Vendor ${id} does not exist`);
    }
    const updated = await this.vendors.update(id, {
      ...input,
      ...(input.creditLimit !== undefined
        ? { creditLimit: normaliseCreditLimit(input.creditLimit) }
        : {}),
      // Stamped only when this update actually touches notes — the same
      // rule, and the same single-field honesty, as Client.notesUpdatedAt.
      ...(input.notes !== undefined ? { notesUpdatedAt: new Date() } : {}),
    });
    this.events.publish(
      createEvent('vendor.updated', { vendorId: updated.id, name: updated.name }),
    );
    return updated;
  }

  async archiveVendor(id: string): Promise<void> {
    const existing = await this.vendors.findById(id);
    if (!existing) {
      throw new NotFoundError(`Vendor ${id} does not exist`);
    }
    await this.vendors.archive(id);
    this.events.publish(createEvent('vendor.archived', { vendorId: id }));
  }

  async createBill(input: CreateBillInput): Promise<BillWithDue> {
    const vendor = await this.vendors.findById(input.vendorId);
    if (!vendor) {
      throw new NotFoundError(`Vendor ${input.vendorId} does not exist`);
    }
    if (vendor.archivedAt) {
      throw new ValidationError('Cannot bill an archived vendor');
    }
    if (input.lines.length === 0) {
      throw new ValidationError('A bill needs at least one line');
    }
    for (const line of input.lines) {
      if (!line.description.trim()) {
        throw new ValidationError('Every bill line needs a description');
      }
      if (Number(line.amount) <= 0) {
        throw new ValidationError('Every bill line amount must be greater than zero');
      }
    }

    const billDate = input.billDate ?? new Date();
    // FR-70 — the vendor's agreed terms when no due date is supplied, and
    // the supplied one verbatim when there is. See `CreateBillInput.dueDate`
    // for why both halves are kept. `vendor` is already loaded above, so
    // deriving costs no extra read, and `paymentTermDays` is NOT NULL with
    // a default of 15, so a vendor nobody has configured still gets a real
    // date rather than an absent one.
    const dueDate = input.dueDate ?? computeDueDate(billDate, vendor.paymentTermDays);
    if (dueDate.getTime() < billDate.getTime()) {
      // Reachable only from a SUPPLIED date: a derived one is billDate plus
      // a term the database constrains to be non-negative, so it can never
      // land before the bill.
      throw new ValidationError('Due date cannot be before the bill date');
    }

    const categoryAccount = await resolveAccountByCode(
      this.accounts,
      input.categoryAccountCode,
      'EXPENSE',
    );

    const subtotal = computeSubtotal(input.lines);

    // By ROLE, never by code (R-11/TR-COA-01) — the expense category is
    // founder-picked by code above, but Accounts Payable is what the
    // ENGINE finds for itself.
    const payableAccount = await this.resolver.resolve('ACCOUNTS_PAYABLE');

    // Generated up front so the entry can carry `sourceId` (FR-46) even
    // though it is posted BEFORE the bill row exists — the same order
    // Payment already uses.
    const billId = generateId();
    let postedReferenceNumber = '';

    const bill = await this.billUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'EXPENSE',
        entryDate: billDate,
        createdByFounderId: input.createdByFounderId,
        // The bill number cannot appear here: Trigger 9 assigns it when the
        // row below is inserted, which is after this entry exists.
        reason: `Bill recorded from ${vendor.name}`,
        sourceType: 'BILL',
        sourceId: billId,
        lines: buildBillRecordLines(subtotal, categoryAccount.id, payableAccount.id),
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.billRepository.create({
        id: billId,
        vendorId: vendor.id,
        categoryAccountId: categoryAccount.id,
        createdByFounderId: input.createdByFounderId,
        billDate,
        dueDate,
        subtotal,
        vendorReferenceNumber: input.vendorReferenceNumber,
        journalEntryId: entry.id,
        lines: input.lines.map((line) => ({
          id: generateId(),
          description: line.description,
          amount: line.amount,
        })),
      });
    });

    this.publishBillRecorded(bill, postedReferenceNumber);

    const due = computeBillSettlement(bill, new Date());
    return { ...due, lines: bill.lines, payments: bill.payments };
  }

  /** Best-effort, post-commit only. `journal.posted` is republished here
   * because postWithinTransaction never publishes anything itself — without
   * it, the Dashboard, Timeline and Audit Trail would never see the entry
   * that recognizes the expense. Mirrors publishInvoiceIssued exactly. */
  private publishBillRecorded(bill: BillWithDetails, referenceNumber: string): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: bill.journalEntryId!,
          referenceNumber,
          entryType: 'EXPENSE',
          createdByFounderId: bill.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('bill.created', {
          billId: bill.id,
          billNumber: bill.billNumber,
          vendorId: bill.vendorId,
          createdByFounderId: bill.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }

  async listBills(filter: BillListFilter = {}): Promise<BillDue[]> {
    const rows = await this.bills.findMany(filter);
    const asOf = new Date();
    return rows.map((row) => computeBillSettlement(row, asOf));
  }

  async getBill(id: string): Promise<BillWithDue> {
    const bill = await this.bills.findById(id);
    if (!bill) {
      throw new NotFoundError(`Bill ${id} does not exist`);
    }
    const due = computeBillSettlement(bill, new Date());
    return { ...due, lines: bill.lines, payments: bill.payments };
  }

  async archiveBill(id: string): Promise<void> {
    const existing = await this.bills.findById(id);
    if (!existing) {
      throw new NotFoundError(`Bill ${id} does not exist`);
    }
    await this.bills.archive(id);
    this.events.publish(createEvent('bill.archived', { billId: id }));
  }

  /**
   * PAYING A SUPPLIER — debit Accounts Payable, credit the money location.
   *
   * This method used to post the EXPENSE, and that was the cash-basis
   * defect on the payables side: the cost had already been incurred when
   * the bill arrived, so recognizing it again when the money left counted
   * it twice. A vendor payment is not a new expense (AC-111) — it
   * discharges a liability with cash, and the P&L does not move.
   */
  async recordPayment(input: RecordPaymentInput): Promise<Payment> {
    const bill = await this.bills.findById(input.billId);
    if (!bill) {
      throw new NotFoundError(`Bill ${input.billId} does not exist`);
    }

    const paymentAmount = new Prisma.Decimal(input.amount);
    if (!paymentAmount.greaterThan(0)) {
      throw new ValidationError('A payment amount must be greater than zero');
    }

    await this.validatePaymentAllocations(bill, paymentAmount, input);

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    const payableAccount = await this.resolver.resolve('ACCOUNTS_PAYABLE');

    const paidDate = input.paidDate ?? new Date();
    const paymentId = generateId();
    let postedReferenceNumber = '';

    // Unlike a Receipt (always an inflow), this is an outflow — Trigger 3
    // (Two-Check Rule / BR-19) can genuinely reject this transaction if
    // moneyAccount doesn't currently hold enough. That rejection
    // propagates as a normal thrown error; there is nothing to catch or
    // special-case here, and the accrual conversion does not change it:
    // the money line is identical to the one the old posting produced.
    const payment = await this.paymentUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        // Not EXPENSE any more: no cost is recognized here. A liability is
        // settled with cash, which is what TRANSFER says truthfully.
        entryType: 'TRANSFER',
        entryDate: paidDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Vendor payment: bill ${bill.billNumber}`,
        sourceType: 'PAYMENT',
        sourceId: paymentId,
        lines: buildPaymentSettlementLines(
          paymentAmount,
          payableAccount.id,
          moneyGLAccount.id,
          moneyAccount.id,
        ),
      });
      postedReferenceNumber = entry.referenceNumber;

      const created = await ctx.paymentRepository.create({
        id: paymentId,
        billId: bill.id,
        amount: paymentAmount,
        moneyAccountId: moneyAccount.id,
        paidDate,
        journalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });

      // Written only when the caller actually spread this payment across
      // bills — a single-bill payment gets no allocation rows, which keeps
      // `Payment.billId` authoritative for it and means nothing
      // pre-existing needs migrating.
      for (const allocation of input.allocations ?? []) {
        await ctx.paymentAllocationRepository.create({
          id: generateId(),
          paymentId,
          billId: allocation.billId,
          amountApplied: new Prisma.Decimal(allocation.amount),
        });
      }

      return created;
    });

    this.publishPaymentRecorded(bill, payment, postedReferenceNumber);
    return payment;
  }

  /**
   * Validates what this payment settles — the payables twin of Client
   * Due's `validateReceiptAllocations`, with the same three invariants and
   * the same reasons: a bill must have been RECORDED to the ledger (else
   * debiting Accounts Payable would drive it negative), no allocation may
   * exceed its bill's outstanding balance, and the set must sum to exactly
   * the payment amount, since the entry debits Accounts Payable for the
   * full amount paid.
   */
  private async validatePaymentAllocations(
    anchor: BillWithDetails,
    paymentAmount: Prisma.Decimal,
    input: RecordPaymentInput,
  ): Promise<void> {
    const requested: PaymentAllocationInput[] =
      input.allocations && input.allocations.length > 0
        ? input.allocations
        : [{ billId: anchor.id, amount: paymentAmount.toFixed(2) }];

    const seen = new Set<string>();
    let total = zero();
    for (const allocation of requested) {
      if (seen.has(allocation.billId)) {
        throw new ValidationError(
          `Bill ${allocation.billId} appears twice in this payment's allocations — combine them ` +
            'into one line',
        );
      }
      seen.add(allocation.billId);

      const amount = new Prisma.Decimal(allocation.amount);
      if (!amount.greaterThan(0)) {
        throw new ValidationError('Every allocated amount must be greater than zero');
      }
      total = total.plus(amount);

      const bill =
        allocation.billId === anchor.id ? anchor : await this.bills.findById(allocation.billId);
      if (!bill) {
        throw new NotFoundError(`Bill ${allocation.billId} does not exist`);
      }
      if (bill.archivedAt) {
        throw new ValidationError('Cannot record a payment against an archived bill');
      }
      if (!bill.journalEntryId) {
        throw new ValidationError(
          `Bill ${bill.billNumber} was never recorded in your books, so there is no amount owed ` +
            'against it to settle. It dates from before this business started tracking what it ' +
            'owes suppliers. Ask for it to be brought in before paying it off here.',
        );
      }

      const due = computeBillSettlement(bill, new Date());
      if (amount.greaterThan(due.outstandingAmount)) {
        throw new ValidationError(
          `You put ${formatTaka(amount.toFixed(2))} against bill ${bill.billNumber}, but only ` +
            `${formatTaka(due.outstandingAmount.toFixed(2))} is still owed on it. Lower the ` +
            'amount, or put the rest against another bill.',
        );
      }
    }

    if (total.greaterThan(paymentAmount)) {
      throw new ValidationError(
        `You have shared out ${formatTaka(total.toFixed(2))} across the bills, which is ` +
          `${formatTaka(total.minus(paymentAmount).toFixed(2))} more than the ` +
          `${formatTaka(paymentAmount.toFixed(2))} paid. Lower one of the amounts.`,
      );
    }
    if (!total.equals(paymentAmount)) {
      throw new ValidationError(
        `You have shared out ${formatTaka(total.toFixed(2))} of a ` +
          `${formatTaka(paymentAmount.toFixed(2))} payment — ` +
          `${formatTaka(paymentAmount.minus(total).toFixed(2))} is still unassigned. Every taka ` +
          'paid reduces what you owe a supplier, so all of it has to be put against a bill.',
      );
    }
  }

  /** Best-effort, post-commit only (same rule as JournalPostingService's
   * own publishPosted) — recordPayment's transaction has already
   * committed by the time this runs. Mirrors ClientDueServiceImpl's own
   * publishReceiptRecorded exactly: postWithinTransaction never publishes
   * anything on its own, so journal.posted is republished here so
   * Dashboard/Timeline/Audit Trail see this entry like any other normal
   * posting. */
  private publishPaymentRecorded(
    bill: BillWithPayments,
    payment: Payment,
    referenceNumber: string,
  ): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: payment.journalEntryId,
          referenceNumber,
          // TRANSFER, matching what was actually posted — see recordPayment
          // for why a supplier payment is no longer an EXPENSE entry.
          entryType: 'TRANSFER',
          createdByFounderId: payment.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('vendor.paymentRecorded', {
          paymentId: payment.id,
          billId: bill.id,
          vendorId: bill.vendorId,
          journalEntryId: payment.journalEntryId,
          amount: payment.amount.toFixed(2),
          recordedByFounderId: payment.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other
      // post-commit publisher in this codebase.
    }
  }

  /**
   * FR-87 — record a vendor's credit note against a bill.
   *
   * The payables mirror of `recordCreditNote`, and the first thing on this
   * side that reduces a debt without money moving.
   *
   * ── The posting reduces PAYABLES, never the original expense ─────────
   *
   * Debit Accounts Payable, credit the contra-expense account. See
   * `buildVendorCreditNoteLines` for the two reasons that matter: crediting
   * the account the bill originally hit would restate a period that may
   * already be closed, and it would erase the difference between "billed
   * ৳10,000, returned ৳2,000" and "billed ৳8,000".
   *
   * Atomic — the row and its entry commit together, so the AP subledger and
   * the ledger can never disagree about what a bill still owes.
   */
  async recordVendorCreditNote(input: RecordVendorCreditNoteInput): Promise<VendorCreditNote> {
    const bill = await this.bills.findById(input.billId);
    if (!bill) {
      throw new NotFoundError(`Bill ${input.billId} does not exist`);
    }
    if (bill.archivedAt) {
      throw new ValidationError(
        'This bill is archived, so what you owe on it cannot be reduced. Restore it first if ' +
          'you need to change it.',
      );
    }
    if (!bill.journalEntryId) {
      throw new ValidationError(
        `Bill ${bill.billNumber} was never recorded in your books, so there is no amount owed ` +
          'against it to reduce. It dates from before this business started tracking what it ' +
          'owes suppliers. Ask for it to be brought in first.',
      );
    }
    if (!input.reason.trim()) {
      // Service-level, not a schema default, and deliberately so: a default
      // would manufacture an explanation nobody gave, and a credit with no
      // reason is indistinguishable from a mistake when it is read back.
      throw new ValidationError(
        'A credit note needs a reason — a reduction with none stated is the first thing an ' +
          'auditor asks about',
      );
    }

    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('A credit note amount must be greater than zero');
    }

    const due = computeBillSettlement(bill, new Date());
    if (amount.greaterThan(due.outstandingAmount)) {
      throw new ValidationError(
        `This credit note is ${formatTaka(amount.toFixed(2))}, but only ` +
          `${formatTaka(due.outstandingAmount.toFixed(2))} is still owed on bill ` +
          `${bill.billNumber}. Lower the amount to that or less.`,
      );
    }

    // By role, never by code (R-11) — which account depends on WHY the debt
    // is being reduced, and accrual-posting.ts owns that mapping.
    const contraAccount = await this.resolver.resolve(VENDOR_CREDIT_NOTE_ACCOUNT_ROLE[input.kind]);
    const payableAccount = await this.resolver.resolve('ACCOUNTS_PAYABLE');

    const noteDate = input.noteDate ?? new Date();
    const noteId = generateId();
    let postedReferenceNumber = '';

    const note = await this.vendorCreditNoteUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: VENDOR_CREDIT_NOTE_ENTRY_TYPE[input.kind],
        entryDate: noteDate,
        createdByFounderId: input.createdByFounderId,
        reason: `${input.kind} on bill ${bill.billNumber}: ${input.reason}`,
        sourceType: 'VENDOR_CREDIT_NOTE',
        sourceId: noteId,
        lines: buildVendorCreditNoteLines(amount, payableAccount.id, contraAccount.id),
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.vendorCreditNoteRepository.create({
        id: noteId,
        billId: bill.id,
        noteDate,
        amount,
        kind: input.kind,
        reason: input.reason,
        journalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });
    });

    // Only `journal.posted`, matching the receivables side exactly: there
    // is no vendor-credit-note event in the catalog, and inventing one here
    // would be a second, redundant channel for something the Timeline and
    // Audit Trail already see through the entry itself.
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: note.journalEntryId,
          referenceNumber: postedReferenceNumber,
          entryType: VENDOR_CREDIT_NOTE_ENTRY_TYPE[input.kind],
          createdByFounderId: input.createdByFounderId,
        }),
      );
    } catch {
      // POST-COMMIT, best effort — the note is recorded either way.
    }

    return note;
  }

  /**
   * AP due and aging, optionally AS AT a past date (DU-02). The payables
   * twin of `getClientDueReport` — see that method for why BOTH filters are
   * required and what each one alone gets wrong.
   *
   * A bill DATED after `asOf` had not arrived yet; a payment dated after
   * `asOf` had not been made. Counting the second is the dangerous
   * direction here too, in the mirror sense: it understates what the
   * business owed at period end.
   */
  async getVendorDueReport(asOf: Date = new Date()): Promise<VendorDueReport> {
    const [vendors, billRows] = await Promise.all([this.vendors.findMany(), this.bills.findMany()]);
    const allDues = billRows
      .filter((row) => row.billDate.getTime() <= asOf.getTime())
      .map((row) => computeBillSettlement(row, asOf, { settledUpTo: asOf }));

    const vendorDues: VendorDue[] = vendors.map((vendor) => {
      const dues = allDues.filter((due) => due.bill.vendorId === vendor.id);
      const totalDue = dues.reduce(
        (sum, due) =>
          due.outstandingAmount.greaterThan(0) ? sum.plus(due.outstandingAmount) : sum,
        zero(),
      );
      return { vendor, totalDue, bills: dues };
    });

    const companyTotalDue = vendorDues.reduce((sum, v) => sum.plus(v.totalDue), zero());
    const overdueTotal = allDues.reduce(
      (sum, due) => (due.overdue ? sum.plus(due.outstandingAmount) : sum),
      zero(),
    );
    const aging = buildAgingBuckets(allDues, asOf);

    return { companyTotalDue, overdueTotal, aging, vendors: vendorDues };
  }
}

export const vendorDueService = new VendorDueServiceImpl();
