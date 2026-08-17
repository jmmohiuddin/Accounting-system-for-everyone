import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toJournalEntryDto } from '../../src/api-contracts/journal.js';
import type { JournalEntryWithLines } from '../../src/services/journal-posting/types.js';

const fakeEntry: JournalEntryWithLines = {
  id: 'entry-1',
  entryType: 'REVENUE',
  referenceNumber: 'JE-2026-000001',
  entryDate: new Date('2026-01-10'),
  serverCreatedAt: new Date('2026-01-10T09:00:00.000Z'),
  createdByFounderId: 'founder-1',
  reason: 'Client payment: Acme Corp',
  reversalOfEntryId: null,
  sourceEntryId: null,
  sourceType: null,
  sourceId: null,
  isAdjusting: false,
  isClosing: false,
  lines: [
    {
      id: 'line-1',
      journalEntryId: 'entry-1',
      accountId: 'acct-bank',
      debit: new Prisma.Decimal('80000'),
      credit: new Prisma.Decimal(0),
      moneyAccountId: 'money-1',
      founderId: null,
      createdAt: new Date('2026-01-10'),
    },
    {
      id: 'line-2',
      journalEntryId: 'entry-1',
      accountId: 'acct-revenue',
      debit: new Prisma.Decimal(0),
      credit: new Prisma.Decimal('80000'),
      moneyAccountId: null,
      founderId: null,
      createdAt: new Date('2026-01-10'),
    },
  ],
};

describe('toJournalEntryDto', () => {
  it('serializes every monetary value as a fixed 2dp string, never a native number', () => {
    const dto = toJournalEntryDto(fakeEntry);
    expect(dto.lines[0]?.debit).toBe('80000.00');
    expect(dto.lines[0]?.credit).toBe('0.00');
    expect(dto.lines[1]?.debit).toBe('0.00');
    expect(dto.lines[1]?.credit).toBe('80000.00');
    expect(typeof dto.lines[0]?.debit).toBe('string');
  });

  it('serializes dates as ISO strings', () => {
    const dto = toJournalEntryDto(fakeEntry);
    expect(dto.serverCreatedAt).toBe('2026-01-10T09:00:00.000Z');
  });

  it('passes through nullable fields as null, not undefined', () => {
    const dto = toJournalEntryDto(fakeEntry);
    expect(dto.reversalOfEntryId).toBeNull();
    expect(dto.sourceEntryId).toBeNull();
  });

  it('carries the reason field through unchanged', () => {
    const dto = toJournalEntryDto(fakeEntry);
    expect(dto.reason).toBe('Client payment: Acme Corp');
  });

  it('preserves line count and order', () => {
    const dto = toJournalEntryDto(fakeEntry);
    expect(dto.lines).toHaveLength(2);
    expect(dto.lines[0]?.accountId).toBe('acct-bank');
    expect(dto.lines[1]?.accountId).toBe('acct-revenue');
  });
});
