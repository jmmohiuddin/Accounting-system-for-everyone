import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toTimelineEntryDto } from '../../src/api-contracts/timeline.js';

describe('toTimelineEntryDto', () => {
  it('serializes a present amount as a fixed 2dp string', () => {
    const dto = toTimelineEntryDto({
      id: 'e1',
      referenceNumber: 'JE-2026-000001',
      entryType: 'REVENUE',
      date: new Date('2026-01-10'),
      description: 'Client payment received',
      amount: new Prisma.Decimal('80000'),
      founderId: 'f1',
      reversalOfEntryId: null,
    });
    expect(dto.amount).toBe('80000.00');
  });

  it('serializes a null amount (e.g. a suppressed-type entry queried directly) as null, not "0.00"', () => {
    const dto = toTimelineEntryDto({
      id: 'e1',
      referenceNumber: 'JE-2026-000002',
      entryType: 'FORMAL_EQUITY_ADJUSTMENT',
      date: new Date('2026-01-10'),
      description: 'Profit share allocated',
      amount: null,
      founderId: null,
      reversalOfEntryId: null,
    });
    expect(dto.amount).toBeNull();
  });

  it('a genuinely zero (but non-null) amount still serializes as "0.00", not null', () => {
    const dto = toTimelineEntryDto({
      id: 'e1',
      referenceNumber: 'JE-2026-000003',
      entryType: 'TRANSFER',
      date: new Date('2026-01-10'),
      description: 'Money moved',
      amount: new Prisma.Decimal(0),
      founderId: null,
      reversalOfEntryId: null,
    });
    expect(dto.amount).toBe('0.00');
  });
});
