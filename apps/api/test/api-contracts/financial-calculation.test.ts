import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toMoneySnapshotDto, toRunwayDto } from '../../src/api-contracts/financial-calculation.js';

describe('toMoneySnapshotDto', () => {
  it('serializes each money location plus the three totals', () => {
    const dto = toMoneySnapshotDto({
      moneyLocations: [
        {
          moneyAccountId: 'm1',
          name: 'Brac Bank',
          type: 'BANK',
          balance: new Prisma.Decimal('70000'),
        },
      ],
      totalLiquid: new Prisma.Decimal('70000'),
      totalAssets: new Prisma.Decimal('30000'),
      totalNetWorth: new Prisma.Decimal('100000'),
    });
    expect(dto.moneyLocations[0]?.balance).toBe('70000.00');
    expect(dto.totalNetWorth).toBe('100000.00');
  });
});

describe('toRunwayDto', () => {
  it('serializes runwayMonths to one decimal place when present', () => {
    const dto = toRunwayDto({
      liquidBalance: new Prisma.Decimal('300000'),
      avgMonthlyExpense: new Prisma.Decimal('100000'),
      runwayMonths: new Prisma.Decimal('3'),
    });
    expect(dto.runwayMonths).toBe('3.0');
  });

  it('serializes a null runwayMonths (no expense history) as null, never a manufactured number', () => {
    const dto = toRunwayDto({
      liquidBalance: new Prisma.Decimal('300000'),
      avgMonthlyExpense: new Prisma.Decimal(0),
      runwayMonths: null,
    });
    expect(dto.runwayMonths).toBeNull();
  });
});
