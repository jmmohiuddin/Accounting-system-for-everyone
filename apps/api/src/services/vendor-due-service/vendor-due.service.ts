import { Prisma, type Payment, type Vendor } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { vendorRepository } from '../../repositories/vendor-repository/vendor.repository.js';
import type { VendorRepository } from '../../repositories/vendor-repository/types.js';
import { billRepository } from '../../repositories/bill-repository/bill.repository.js';
import type { BillRepository, BillWithPayments } from '../../repositories/bill-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { paymentUnitOfWork } from '../../repositories/payment-unit-of-work/payment-unit-of-work.js';
import type { PaymentUnitOfWork } from '../../repositories/payment-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { buildAgingBuckets, computeBillDue, computeSubtotal } from './due-calculation.js';
import type {
  BillDue,
  BillListFilter,
  BillWithDue,
  CreateBillInput,
  CreateVendorInput,
  RecordPaymentInput,
  UpdateVendorInput,
  VendorDue,
  VendorDueReport,
  VendorDueService,
} from './types.js';

function zero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

export class VendorDueServiceImpl implements VendorDueService {
  constructor(
    private readonly vendors: VendorRepository = vendorRepository,
    private readonly bills: BillRepository = billRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly paymentUow: PaymentUnitOfWork = paymentUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createVendor(input: CreateVendorInput): Promise<Vendor> {
    if (!input.name.trim()) {
      throw new ValidationError('A vendor needs a name');
    }
    const vendor = await this.vendors.create({
      id: generateId(),
      name: input.name,
      contactInfo: input.contactInfo,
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
    const updated = await this.vendors.update(id, input);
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
    if (input.dueDate.getTime() < billDate.getTime()) {
      throw new ValidationError('Due date cannot be before the bill date');
    }

    const categoryAccount = await resolveAccountByCode(
      this.accounts,
      input.categoryAccountCode,
      'EXPENSE',
    );

    const subtotal = computeSubtotal(input.lines);

    const bill = await this.bills.create({
      id: generateId(),
      vendorId: vendor.id,
      categoryAccountId: categoryAccount.id,
      createdByFounderId: input.createdByFounderId,
      billDate,
      dueDate: input.dueDate,
      subtotal,
      vendorReferenceNumber: input.vendorReferenceNumber,
      lines: input.lines.map((line) => ({
        id: generateId(),
        description: line.description,
        amount: line.amount,
      })),
    });

    this.events.publish(
      createEvent('bill.created', {
        billId: bill.id,
        billNumber: bill.billNumber,
        vendorId: vendor.id,
        createdByFounderId: input.createdByFounderId,
      }),
    );

    const due = computeBillDue(bill, bill.payments, new Date());
    return { ...due, lines: bill.lines, payments: bill.payments };
  }

  async listBills(filter: BillListFilter = {}): Promise<BillDue[]> {
    const rows = await this.bills.findMany(filter);
    const asOf = new Date();
    return rows.map((row) => computeBillDue(row, row.payments, asOf));
  }

  async getBill(id: string): Promise<BillWithDue> {
    const bill = await this.bills.findById(id);
    if (!bill) {
      throw new NotFoundError(`Bill ${id} does not exist`);
    }
    const due = computeBillDue(bill, bill.payments, new Date());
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

  async recordPayment(input: RecordPaymentInput): Promise<Payment> {
    const bill = await this.bills.findById(input.billId);
    if (!bill) {
      throw new NotFoundError(`Bill ${input.billId} does not exist`);
    }
    if (bill.archivedAt) {
      throw new ValidationError('Cannot record a payment against an archived bill');
    }

    const paymentAmount = new Prisma.Decimal(input.amount);
    if (!paymentAmount.greaterThan(0)) {
      throw new ValidationError('A payment amount must be greater than zero');
    }

    const due = computeBillDue(bill, bill.payments, new Date());
    if (paymentAmount.greaterThan(due.outstandingAmount)) {
      throw new ValidationError(
        `Payment amount (${paymentAmount.toFixed(2)}) exceeds the bill's outstanding balance ` +
          `(${due.outstandingAmount.toFixed(2)})`,
      );
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.accounts,
      input.moneyAccountId,
    );

    const paidDate = input.paidDate ?? new Date();
    let postedReferenceNumber = '';

    // Unlike a Receipt (always an inflow), this is an outflow — Trigger 3
    // (Two-Check Rule / BR-19) can genuinely reject this transaction if
    // moneyAccount doesn't currently hold enough. That rejection
    // propagates as a normal thrown error; there is nothing to catch or
    // special-case here — the same behavior every other EXPENSE-shaped
    // posting in this codebase already has.
    const payment = await this.paymentUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'EXPENSE',
        entryDate: paidDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Vendor payment: bill ${bill.billNumber}`,
        lines: [
          { accountId: bill.categoryAccountId, debit: paymentAmount },
          {
            accountId: moneyGLAccount.id,
            credit: paymentAmount,
            moneyAccountId: moneyAccount.id,
          },
        ],
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.paymentRepository.create({
        id: generateId(),
        billId: bill.id,
        amount: paymentAmount,
        moneyAccountId: moneyAccount.id,
        paidDate,
        journalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });
    });

    this.publishPaymentRecorded(bill, payment, postedReferenceNumber);
    return payment;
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
          entryType: 'EXPENSE',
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

  async getVendorDueReport(): Promise<VendorDueReport> {
    const [vendors, billRows] = await Promise.all([this.vendors.findMany(), this.bills.findMany()]);
    const asOf = new Date();
    const allDues = billRows.map((row) => computeBillDue(row, row.payments, asOf));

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
