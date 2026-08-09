import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Invoice, Receipt } from '@prisma/client';
import {
  bucketForInvoice,
  buildAgingBuckets,
  computeDueDate,
  computeSubtotal,
  computeVatAmount,
  splitReceiptAmount,
  VAT_RATE,
} from '../../../src/services/client-due-service/due-calculation.js';
import { computeInvoiceDue } from '../../../src/services/client-due-service/due-calculation.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-1',
    clientId: 'client-1',
    dealId: 'deal-1',
    invoiceNumber: 'INV-2026-000001',
    issueDate: new Date('2026-01-01T00:00:00.000Z'),
    dueDate: new Date('2026-01-16T00:00:00.000Z'),
    revenueAccountId: 'revenue-1',
    subtotal: d('1000.00'),
    vatExempt: false,
    vatExemptReason: null,
    vatAmount: d('50.00'),
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function receipt(amount: string, overrides: Partial<Receipt> = {}): Receipt {
  return {
    id: 'receipt-1',
    invoiceId: 'inv-1',
    amount: d(amount),
    moneyAccountId: 'money-1',
    receivedDate: new Date('2026-01-10T00:00:00.000Z'),
    method: null,
    note: null,
    journalEntryId: 'entry-1',
    createdByFounderId: 'founder-1',
    createdAt: new Date('2026-01-10T00:00:00.000Z'),
    ...overrides,
  };
}

describe('computeDueDate (BR-10)', () => {
  it('is always exactly 15 days after issueDate', () => {
    const due = computeDueDate(new Date('2026-01-01T00:00:00.000Z'));
    expect(due.toISOString()).toBe('2026-01-16T00:00:00.000Z');
  });
});

describe('computeSubtotal', () => {
  it('sums every line amount', () => {
    const subtotal = computeSubtotal([{ amount: '100.50' }, { amount: '250.25' }]);
    expect(subtotal.toFixed(2)).toBe('350.75');
  });
});

describe('computeVatAmount (BR-15/RV-08, flat 5%)', () => {
  it('is zero when exempt, regardless of subtotal', () => {
    expect(computeVatAmount(d('1000.00'), true).toFixed(2)).toBe('0.00');
  });

  it('is exactly 5% of subtotal, rounded to 2dp, when not exempt', () => {
    expect(VAT_RATE.toFixed(2)).toBe('0.05');
    expect(computeVatAmount(d('1000.00'), false).toFixed(2)).toBe('50.00');
    expect(computeVatAmount(d('999.99'), false).toFixed(2)).toBe('50.00');
  });
});

describe('computeInvoiceDue', () => {
  const asOf = new Date('2026-01-20T00:00:00.000Z');

  it('UNPAID: no receipts at all', () => {
    const due = computeInvoiceDue(invoice(), [], asOf);
    expect(due.totalAmount.toFixed(2)).toBe('1050.00');
    expect(due.totalReceived.toFixed(2)).toBe('0.00');
    expect(due.outstandingAmount.toFixed(2)).toBe('1050.00');
    expect(due.status).toBe('UNPAID');
  });

  it('PARTIALLY_PAID: some but not all received', () => {
    const due = computeInvoiceDue(invoice(), [receipt('500.00')], asOf);
    expect(due.outstandingAmount.toFixed(2)).toBe('550.00');
    expect(due.status).toBe('PARTIALLY_PAID');
  });

  it('PAID: receipts sum to the full total', () => {
    const due = computeInvoiceDue(invoice(), [receipt('1050.00')], asOf);
    expect(due.outstandingAmount.toFixed(2)).toBe('0.00');
    expect(due.status).toBe('PAID');
  });

  it('overdue is true only when outstanding AND past dueDate', () => {
    const overdueInvoice = invoice({ dueDate: new Date('2026-01-10T00:00:00.000Z') });
    const notYetDueInvoice = invoice({ dueDate: new Date('2026-02-01T00:00:00.000Z') });

    expect(computeInvoiceDue(overdueInvoice, [], asOf).overdue).toBe(true);
    expect(computeInvoiceDue(notYetDueInvoice, [], asOf).overdue).toBe(false);
    // Paid invoices are never overdue even if the due date has passed.
    expect(computeInvoiceDue(overdueInvoice, [receipt('1050.00')], asOf).overdue).toBe(false);
  });
});

describe('splitReceiptAmount', () => {
  it('splits proportionally to the invoice VAT ratio, rounded to 2dp', () => {
    // 1050 total (1000 + 50 VAT) -> a 500 receipt is exactly half of each.
    const { revenuePortion, vatPortion } = splitReceiptAmount(d('500.00'), invoice());
    expect(revenuePortion.toFixed(2)).toBe('476.19');
    expect(vatPortion.toFixed(2)).toBe('23.81');
    // Never loses or invents money for this one receipt.
    expect(revenuePortion.plus(vatPortion).toFixed(2)).toBe('500.00');
  });

  it('is entirely revenue, zero VAT, for a VAT-exempt invoice', () => {
    const exempt = invoice({ vatExempt: true, vatAmount: d('0') });
    const { revenuePortion, vatPortion } = splitReceiptAmount(d('300.00'), exempt);
    expect(revenuePortion.toFixed(2)).toBe('300.00');
    expect(vatPortion.toFixed(2)).toBe('0.00');
  });

  it('a full-payment receipt exactly matches the invoice split', () => {
    const { revenuePortion, vatPortion } = splitReceiptAmount(d('1050.00'), invoice());
    expect(revenuePortion.toFixed(2)).toBe('1000.00');
    expect(vatPortion.toFixed(2)).toBe('50.00');
  });
});

describe('aging buckets', () => {
  const asOf = new Date('2026-04-01T00:00:00.000Z');

  it('buckets by days past due: CURRENT, 1-30, 31-60, 61-90, 90+', () => {
    const current = computeInvoiceDue(
      invoice({ id: 'a', dueDate: new Date('2026-04-15T00:00:00.000Z') }),
      [],
      asOf,
    );
    const b1 = computeInvoiceDue(
      invoice({ id: 'b', dueDate: new Date('2026-03-20T00:00:00.000Z') }),
      [],
      asOf,
    );
    const b31 = computeInvoiceDue(
      invoice({ id: 'c', dueDate: new Date('2026-02-15T00:00:00.000Z') }),
      [],
      asOf,
    );
    const b61 = computeInvoiceDue(
      invoice({ id: 'd', dueDate: new Date('2026-01-15T00:00:00.000Z') }),
      [],
      asOf,
    );
    const b90 = computeInvoiceDue(
      invoice({ id: 'e', dueDate: new Date('2025-12-01T00:00:00.000Z') }),
      [],
      asOf,
    );

    expect(bucketForInvoice(current, asOf)).toBe('CURRENT');
    expect(bucketForInvoice(b1, asOf)).toBe('1-30');
    expect(bucketForInvoice(b31, asOf)).toBe('31-60');
    expect(bucketForInvoice(b61, asOf)).toBe('61-90');
    expect(bucketForInvoice(b90, asOf)).toBe('90+');
  });

  it('excludes fully paid invoices from every bucket', () => {
    const paid = computeInvoiceDue(
      invoice({ dueDate: new Date('2026-01-01T00:00:00.000Z') }),
      [receipt('1050.00')],
      asOf,
    );
    const buckets = buildAgingBuckets([paid], asOf);
    for (const bucket of buckets) {
      expect(bucket.amount.toFixed(2)).toBe('0.00');
    }
  });

  it('sums multiple outstanding invoices into the same bucket', () => {
    const dueDate = new Date('2026-03-01T00:00:00.000Z'); // 31 days before asOf
    const one = computeInvoiceDue(
      invoice({ id: 'x', dueDate, subtotal: d('100'), vatAmount: d('0') }),
      [],
      asOf,
    );
    const two = computeInvoiceDue(
      invoice({ id: 'y', dueDate, subtotal: d('200'), vatAmount: d('0') }),
      [],
      asOf,
    );

    const buckets = buildAgingBuckets([one, two], asOf);
    const thirtyOneToSixty = buckets.find((b) => b.label === '31-60')!;
    expect(thirtyOneToSixty.amount.toFixed(2)).toBe('300.00');
  });
});
