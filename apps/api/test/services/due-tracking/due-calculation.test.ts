import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  bucketForDate,
  buildAgingBuckets,
  computeDue,
  computeLineTotal,
} from '../../../src/services/due-tracking/due-calculation.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/**
 * Direct coverage for the genuinely shared infrastructure between
 * Client Due and Vendor Due (founder decision 2026-07-23). Client Due's
 * own due-calculation.test.ts exercises this indirectly through
 * computeInvoiceDue/buildAgingBuckets; this file proves the shared
 * primitives themselves, domain-agnostic, so a future Vendor Due
 * regression here would be caught here first.
 */

describe('computeLineTotal', () => {
  it('sums every line amount, accepting string/number/Decimal', () => {
    expect(computeLineTotal([{ amount: '100.50' }, { amount: 250.25 }]).toFixed(2)).toBe('350.75');
  });

  it('is zero for an empty line list', () => {
    expect(computeLineTotal([]).toFixed(2)).toBe('0.00');
  });
});

describe('computeDue', () => {
  const asOf = new Date('2026-01-20T00:00:00.000Z');
  const dueDate = new Date('2026-01-16T00:00:00.000Z');

  it('UNPAID: nothing paid yet', () => {
    const due = computeDue(d('1000.00'), d('0.00'), dueDate, asOf);
    expect(due.outstandingAmount.toFixed(2)).toBe('1000.00');
    expect(due.status).toBe('UNPAID');
  });

  it('PARTIALLY_PAID: some but not all paid', () => {
    const due = computeDue(d('1000.00'), d('400.00'), dueDate, asOf);
    expect(due.outstandingAmount.toFixed(2)).toBe('600.00');
    expect(due.status).toBe('PARTIALLY_PAID');
  });

  it('PAID: fully paid', () => {
    const due = computeDue(d('1000.00'), d('1000.00'), dueDate, asOf);
    expect(due.outstandingAmount.toFixed(2)).toBe('0.00');
    expect(due.status).toBe('PAID');
  });

  it('PAID: overpaid never produces a negative-looking non-PAID status', () => {
    const due = computeDue(d('1000.00'), d('1200.00'), dueDate, asOf);
    expect(due.status).toBe('PAID');
  });

  it('overdue is true only when outstanding AND past dueDate', () => {
    const overdueOne = computeDue(
      d('1000.00'),
      d('0.00'),
      new Date('2026-01-10T00:00:00.000Z'),
      asOf,
    );
    const notYetDue = computeDue(
      d('1000.00'),
      d('0.00'),
      new Date('2026-02-01T00:00:00.000Z'),
      asOf,
    );
    const paidPastDue = computeDue(
      d('1000.00'),
      d('1000.00'),
      new Date('2026-01-10T00:00:00.000Z'),
      asOf,
    );

    expect(overdueOne.overdue).toBe(true);
    expect(notYetDue.overdue).toBe(false);
    expect(paidPastDue.overdue).toBe(false);
  });
});

describe('bucketForDate', () => {
  const asOf = new Date('2026-04-01T00:00:00.000Z');

  it('buckets by days past due: CURRENT, 1-30, 31-60, 61-90, 90+', () => {
    expect(bucketForDate(new Date('2026-04-15T00:00:00.000Z'), asOf)).toBe('CURRENT');
    expect(bucketForDate(new Date('2026-03-20T00:00:00.000Z'), asOf)).toBe('1-30');
    expect(bucketForDate(new Date('2026-02-15T00:00:00.000Z'), asOf)).toBe('31-60');
    expect(bucketForDate(new Date('2026-01-15T00:00:00.000Z'), asOf)).toBe('61-90');
    expect(bucketForDate(new Date('2025-12-01T00:00:00.000Z'), asOf)).toBe('90+');
  });
});

describe('buildAgingBuckets', () => {
  const asOf = new Date('2026-04-01T00:00:00.000Z');

  it('excludes fully paid (non-positive outstanding) entries from every bucket', () => {
    const buckets = buildAgingBuckets(
      [{ outstandingAmount: d('0.00'), dueDate: new Date('2026-01-01T00:00:00.000Z') }],
      asOf,
    );
    for (const bucket of buckets) {
      expect(bucket.amount.toFixed(2)).toBe('0.00');
    }
  });

  it('sums multiple outstanding entries into the same bucket', () => {
    const dueDate = new Date('2026-03-01T00:00:00.000Z'); // 31 days before asOf
    const buckets = buildAgingBuckets(
      [
        { outstandingAmount: d('100.00'), dueDate },
        { outstandingAmount: d('200.00'), dueDate },
      ],
      asOf,
    );
    const thirtyOneToSixty = buckets.find((b) => b.label === '31-60')!;
    expect(thirtyOneToSixty.amount.toFixed(2)).toBe('300.00');
  });

  it('always returns all five labels, even when nothing is outstanding', () => {
    const buckets = buildAgingBuckets([], asOf);
    expect(buckets.map((b) => b.label)).toEqual(['CURRENT', '1-30', '31-60', '61-90', '90+']);
  });
});
