import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toFounderProfileDto, toFounderSummaryDto } from '../../src/api-contracts/founder.js';

describe('toFounderSummaryDto', () => {
  it('passes through id and name unchanged', () => {
    expect(toFounderSummaryDto({ id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false })).toEqual(
      {
        id: 'f1',
        name: 'Abul Bashar Maruf',
        mfaEnabled: false,
      },
    );
  });
});

describe('toFounderProfileDto', () => {
  it('serializes every equity figure as a fixed 2dp string, including a negative Profit Share', () => {
    const dto = toFounderProfileDto({
      founderId: 'f1',
      founderName: 'Abul Bashar Maruf',
      capitalBalance: new Prisma.Decimal('500000'),
      profitShareBalance: new Prisma.Decimal('-600000'),
      totalEquity: new Prisma.Decimal('-100000'),
    });
    expect(dto.capitalBalance).toBe('500000.00');
    expect(dto.profitShareBalance).toBe('-600000.00');
    expect(dto.totalEquity).toBe('-100000.00');
  });
});
