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
  sourceType: string | null = null,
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
    sourceType,
    sourceId: null,
    isAdjusting: false,
    isClosing: false,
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
  it('falls back to the entry type when an entry has no provenance', () => {
    // An ad-hoc income or expense recorded directly, with no invoice or bill
    // behind it. Note REVENUE is no longer "Client payment received": under
    // accrual a bare REVENUE entry is income recognized, not cash arriving.
    expect(describeEntry(fakeEntry('REVENUE', []))).toBe('Income received');
    expect(describeEntry(fakeEntry('EXPENSE', []))).toBe('Expense paid');
    expect(describeEntry(fakeEntry('CAPITAL_CONTRIBUTION', []))).toBe('Capital invested');
    expect(describeEntry(fakeEntry('PROFIT_WITHDRAWAL', []))).toBe('Profit withdrawn');
  });

  it('prefers PROVENANCE over entry type, because entry type is now ambiguous (FR-46)', () => {
    // The case this exists for: issuing an invoice and receiving an ad-hoc
    // payment are BOTH `REVENUE`, and settling an invoice and moving money
    // between your own accounts are BOTH `TRANSFER`. Labelling by entry type
    // alone would call a settlement "income", which is precisely the
    // confusion the accrual change exists to remove — the money arriving is
    // not the sale.
    expect(describeEntry(fakeEntry('REVENUE', [], 'INVOICE'))).toBe('Invoice issued to a client');
    expect(describeEntry(fakeEntry('TRANSFER', [], 'RECEIPT'))).toBe('Client paid an invoice');
    expect(describeEntry(fakeEntry('EXPENSE', [], 'BILL'))).toBe('Bill received from a supplier');
    expect(describeEntry(fakeEntry('TRANSFER', [], 'PAYMENT'))).toBe("Supplier's bill paid");

    // And a plain transfer, with no provenance, still reads as one.
    expect(describeEntry(fakeEntry('TRANSFER', []))).toBe('Money moved');
  });

  it('falls back to the entry type for a provenance it has no wording for', () => {
    // A label from the type is worse than a bespoke one and far better than
    // none — an unlabelled row is the only genuinely bad outcome.
    expect(describeEntry(fakeEntry('EXPENSE', [], 'SOME_FUTURE_ENGINE'))).toBe('Expense paid');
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
      fakeEntry('FORMAL_EQUITY_ADJUSTMENT', [
        { accountId: 'pl-summary', debit: '80000.00' },
        { accountId: 'profit-share', credit: '80000.00' },
      ]),
    );
    expect(amount).toBeNull();
  });
});
