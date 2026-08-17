import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Invoice, Receipt } from '@prisma/client';
import {
  bucketForInvoice,
  buildAgingBuckets,
  computeDueDate,
  DEFAULT_INVOICE_TERM_DAYS,
  computeSubtotal,
  computeTaxAmount,
  computeVatAmount,
  splitReceiptAmount,
} from '../../../src/services/client-due-service/due-calculation.js';
import { computeInvoiceDue } from '../../../src/services/client-due-service/due-calculation.js';
import { salesTaxRate } from '../../../src/config/tax-policy.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-1',
    clientId: 'client-1',
    dealId: 'deal-1',
    invoiceNumber: 'INV-2026-000001',
    journalEntryId: null,
    issueDate: new Date('2026-01-01T00:00:00.000Z'),
    dueDate: new Date('2026-01-16T00:00:00.000Z'),
    revenueAccountId: 'revenue-1',
    subtotal: d('1000.00'),
    vatExempt: false,
    vatExemptReason: null,
    vatAmount: d('50.00'),
    // FR-70 snapshot — all three null means "no credit limit was agreed
    // when this invoice was raised", which is the accurate reading for a
    // fixture that says nothing about limits.
    creditLimitAtIssue: null,
    outstandingAfterIssue: null,
    creditLimitOverage: null,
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

describe('computeDueDate (BR-10, as amended by FR-70)', () => {
  it('adds the terms it is given, not a fixed 15', () => {
    const issue = new Date('2026-01-01T00:00:00.000Z');
    expect(computeDueDate(issue, 30).toISOString()).toBe('2026-01-31T00:00:00.000Z');
    expect(computeDueDate(issue, 60).toISOString()).toBe('2026-03-02T00:00:00.000Z');
    expect(computeDueDate(issue, 90).toISOString()).toBe('2026-04-01T00:00:00.000Z');
  });

  it('produces the pre-FR-70 date at 15 days, exactly', () => {
    // The whole reason the column defaults to 15: an invoice for a party
    // nobody has configured must land on the date BR-10 always produced.
    // Same assertion, to the millisecond, as the fixed-15 version of this
    // test that this replaced.
    const due = computeDueDate(new Date('2026-01-01T00:00:00.000Z'), DEFAULT_INVOICE_TERM_DAYS);
    expect(due.toISOString()).toBe('2026-01-16T00:00:00.000Z');
    expect(DEFAULT_INVOICE_TERM_DAYS).toBe(15);
  });

  it('treats zero terms as due on receipt', () => {
    const issue = new Date('2026-01-01T00:00:00.000Z');
    expect(computeDueDate(issue, 0).toISOString()).toBe(issue.toISOString());
  });

  it('crosses a month and a leap-year February correctly', () => {
    // 2028 is a leap year: 2028-02-15 + 30 days is 2028-03-16, not 03-17,
    // because February has 29 days that year.
    expect(computeDueDate(new Date('2028-02-15T00:00:00.000Z'), 30).toISOString()).toBe(
      '2028-03-16T00:00:00.000Z',
    );
    // 2026 is not: 2026-02-15 + 30 days is 2026-03-17.
    expect(computeDueDate(new Date('2026-02-15T00:00:00.000Z'), 30).toISOString()).toBe(
      '2026-03-17T00:00:00.000Z',
    );
  });
});

describe('computeSubtotal', () => {
  it('sums every line amount', () => {
    const subtotal = computeSubtotal([{ amount: '100.50' }, { amount: '250.25' }]);
    expect(subtotal.toFixed(2)).toBe('350.75');
  });
});

describe('computeTaxAmount (FR-210 — this module knows no rate)', () => {
  it('applies whatever rate it is given, rounded to 2dp', () => {
    // The point of the refactor: this FUNCTION is jurisdiction-neutral. The
    // accounting core as a whole is not yet — the rate still originates in
    // it, one layer up. See src/config/tax-policy.ts for what remains.
    // Hand-computed:
    //   1000.00 x 0.05  = 50.00
    //   1000.00 x 0.15  = 150.00   (a different jurisdiction entirely)
    //   1000.00 x 0.075 = 75.00
    //    333.33 x 0.05  = 16.6665 -> 16.67 (2dp, half-up)
    expect(computeTaxAmount(d('1000.00'), d('0.05')).toFixed(2)).toBe('50.00');
    expect(computeTaxAmount(d('1000.00'), d('0.15')).toFixed(2)).toBe('150.00');
    expect(computeTaxAmount(d('1000.00'), d('0.075')).toFixed(2)).toBe('75.00');
    expect(computeTaxAmount(d('333.33'), d('0.05')).toFixed(2)).toBe('16.67');
  });

  it('a zero rate produces zero tax — a jurisdiction that levies none is not a special case', () => {
    expect(computeTaxAmount(d('1000.00'), d('0')).toFixed(2)).toBe('0.00');
  });
});

describe('computeVatAmount (BR-15/RV-08)', () => {
  it('is zero when exempt, regardless of subtotal OR rate', () => {
    expect(computeVatAmount(d('1000.00'), true, salesTaxRate()).toFixed(2)).toBe('0.00');
    expect(computeVatAmount(d('1000.00'), true, d('0.15')).toFixed(2)).toBe('0.00');
  });

  it('is subtotal x the SUPPLIED rate, rounded to 2dp, when not exempt', () => {
    // Hand-computed at the configured rate (0.05): 1000.00 -> 50.00, and
    // 999.99 x 0.05 = 49.9995 -> 50.00 at 2dp.
    expect(computeVatAmount(d('1000.00'), false, salesTaxRate()).toFixed(2)).toBe('50.00');
    expect(computeVatAmount(d('999.99'), false, salesTaxRate()).toFixed(2)).toBe('50.00');
    // And a rate this module has never heard of works identically — the
    // part of FR-210 that is genuinely closed, in one assertion.
    expect(computeVatAmount(d('1000.00'), false, d('0.20')).toFixed(2)).toBe('200.00');
  });
});

describe('the configured rate (moved to deployment config, value unchanged)', () => {
  it('is still exactly 5%, so nothing this system has ever posted changes', () => {
    // The rate did not change; only where it is stated did. This is the
    // regression guard on the value itself — the byte-identical proof for
    // the POSTED LINES is tax-rate-boundary.test.ts.
    expect(salesTaxRate().toFixed(4)).toBe('0.0500');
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
