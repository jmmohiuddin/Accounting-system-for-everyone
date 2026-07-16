import { describe, it, expect } from 'vitest';
import { Prisma, type JournalEntryType } from '@prisma/client';
import {
  computeHeadlineAmount,
  describeEntry,
} from '../../../src/services/timeline-service/timeline.service.js';
import type { JournalEntryWithLines } from '../../../src/services/journal-posting/types.js';

function fakeEntry(
  entryType: JournalEntryType,
  lines: { accountId: string; debit?: string; credit?: string; moneyAccountId?: string | null }[],
): JournalEntryWithLines {
  return {
    id: 'entry-1',
    entryType,
    referenceNumber: 'JE-2026-000001',
    entryDate: new Date('2026-01-10'),
    serverCreatedAt: new Date('2026-01-10'),
    createdByFounderId: 'founder-1',
    reason: null,
    reversalOfEntryId: null,
    sourceEntryId: null,
    lines: lines.map((l, i) => ({
      id: `line-${i}`,
      journalEntryId: 'entry-1',
      accountId: l.accountId,
      debit: new Prisma.Decimal(l.debit ?? 0),
      credit: new Prisma.Decimal(l.credit ?? 0),
      moneyAccountId: l.moneyAccountId ?? null,
      founderId: null,
      createdAt: new Date('2026-01-10'),
    })),
  };
}

describe('describeEntry', () => {
  it('maps known entry types to plain language', () => {
    expect(describeEntry(fakeEntry('REVENUE', []))).toBe('Client payment received');
    expect(describeEntry(fakeEntry('EXPENSE', []))).toBe('Expense paid');
    expect(describeEntry(fakeEntry('CAPITAL_CONTRIBUTION', []))).toBe('Capital invested');
    expect(describeEntry(fakeEntry('PROFIT_WITHDRAWAL', []))).toBe('Profit withdrawn');
  });

  it('describes a REVERSAL distinctly (TL-06)', () => {
    expect(describeEntry(fakeEntry('REVERSAL', []))).toMatch(/correction/i);
  });
});

describe('computeHeadlineAmount', () => {
  it('returns a positive amount for a single inflow line (e.g. Revenue)', () => {
    const amount = computeHeadlineAmount(
      fakeEntry('REVENUE', [{ accountId: 'bank', debit: '80000.00', moneyAccountId: 'm1' }]),
    );
    expect(amount?.toFixed(2)).toBe('80000.00');
  });

  it('returns a negative amount for a single outflow line (e.g. Expense)', () => {
    const amount = computeHeadlineAmount(
      fakeEntry('EXPENSE', [{ accountId: 'bank', credit: '3500.00', moneyAccountId: 'm1' }]),
    );
    expect(amount?.toFixed(2)).toBe('-3500.00');
  });

  it('picks the destination (positive) side for a Transfer, never nets to zero', () => {
    const amount = computeHeadlineAmount(
      fakeEntry('TRANSFER', [
        { accountId: 'cash', debit: '20000.00', moneyAccountId: 'm2' },
        { accountId: 'bank', credit: '20000.00', moneyAccountId: 'm1' },
      ]),
    );
    expect(amount?.toFixed(2)).toBe('20000.00');
  });

  it('returns null when no line touches a Money Location', () => {
    const amount = computeHeadlineAmount(
      fakeEntry('PROFIT_ALLOCATION', [
        { accountId: 'pl-summary', debit: '80000.00' },
        { accountId: 'profit-share', credit: '80000.00' },
      ]),
    );
    expect(amount).toBeNull();
  });
});
