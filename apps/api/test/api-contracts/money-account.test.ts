import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toMoneyAccountDto } from '../../src/api-contracts/money-account.js';

describe('toMoneyAccountDto', () => {
  it('serializes balance as a fixed 2dp string and archivedAt as null when active', () => {
    const dto = toMoneyAccountDto({
      id: 'm1',
      type: 'BANK',
      name: 'Brac Bank',
      balance: new Prisma.Decimal('45000'),
      archivedAt: null,
    });
    expect(dto.balance).toBe('45000.00');
    expect(dto.archivedAt).toBeNull();
  });

  it('serializes archivedAt as an ISO string when set', () => {
    const dto = toMoneyAccountDto({
      id: 'm1',
      type: 'CASH',
      name: 'Petty Cash',
      balance: new Prisma.Decimal('0'),
      archivedAt: new Date('2026-02-01T00:00:00.000Z'),
    });
    expect(dto.archivedAt).toBe('2026-02-01T00:00:00.000Z');
  });
});
