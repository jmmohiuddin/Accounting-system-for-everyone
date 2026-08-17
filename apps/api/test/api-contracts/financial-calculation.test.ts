import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toMoneySnapshotDto, toRunwayDto } from '../../src/api-contracts/financial-calculation.js';

describe('toMoneySnapshotDto', () => {
  it('serializes each money location plus the full position', () => {
    // A COHERENT position, which the previous fixture was not: it carried
    // totalLiquid 70,000 against totalAssets 30,000, and liquid is a
    // COMPONENT of assets rather than an addend beside it. Nothing caught
    // that, because the old net-worth figure added the two together — the
    // double-count this shape exists to remove. The numbers below are what
    // a real position looks like: 70,000 in the bank plus 30,000 of
    // equipment is 100,000 owned, 40,000 owed, 60,000 left.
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
      totalAssets: new Prisma.Decimal('100000'),
      totalLiabilities: new Prisma.Decimal('40000'),
      totalEquity: new Prisma.Decimal('60000'),
      totalNetWorth: new Prisma.Decimal('60000'),
      positionTiesOut: true,
    });
    expect(dto.moneyLocations[0]?.balance).toBe('70000.00');
    expect(dto.totalLiquid).toBe('70000.00');
    expect(dto.totalAssets).toBe('100000.00');
    expect(dto.totalLiabilities).toBe('40000.00');
    expect(dto.totalEquity).toBe('60000.00');
    expect(dto.totalNetWorth).toBe('60000.00');
    expect(dto.positionTiesOut).toBe(true);
  });

  it('carries a FAILED tie-out through rather than hiding it', () => {
    // `positionTiesOut: false` can only mean the ledger was changed outside
    // the application, since every posted entry balances by itself (BR-01).
    // The contract has to pass that through unaltered: a serializer that
    // dropped the field, or defaulted it to true, would turn the one signal
    // the client has for "do not trust this figure" into silence.
    const dto = toMoneySnapshotDto({
      moneyLocations: [],
      totalLiquid: new Prisma.Decimal('0'),
      totalAssets: new Prisma.Decimal('100000'),
      totalLiabilities: new Prisma.Decimal('40000'),
      totalEquity: new Prisma.Decimal('55000'),
      totalNetWorth: new Prisma.Decimal('60000'),
      positionTiesOut: false,
    });
    expect(dto.positionTiesOut).toBe(false);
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
