import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toFounderEquityStatementDto, toTrialBalanceDto } from '../../src/api-contracts/report.js';

describe('toTrialBalanceDto', () => {
  it('serializes totals and per-line debit/credit as fixed 2dp strings', () => {
    const dto = toTrialBalanceDto({
      asOf: new Date('2026-01-31'),
      lines: [
        {
          accountCode: '1100',
          accountName: 'Bank Account(s)',
          type: 'ASSET',
          debitBalance: new Prisma.Decimal('100000'),
          creditBalance: new Prisma.Decimal(0),
        },
      ],
      totalDebit: new Prisma.Decimal('100000'),
      totalCredit: new Prisma.Decimal('100000'),
      balanced: true,
    });
    expect(dto.lines[0]?.debitBalance).toBe('100000.00');
    expect(dto.totalDebit).toBe('100000.00');
    expect(dto.balanced).toBe(true);
  });
});

describe('toFounderEquityStatementDto', () => {
  it('serializes running balances across capital and profit-share history', () => {
    const dto = toFounderEquityStatementDto({
      founderId: 'f1',
      founderName: 'Abul Bashar Maruf',
      capitalEntries: [
        {
          date: new Date('2026-01-10'),
          referenceNumber: 'JE-2026-000001',
          entryType: 'CAPITAL_CONTRIBUTION',
          amount: new Prisma.Decimal('100000'),
          runningBalance: new Prisma.Decimal('100000'),
        },
      ],
      profitShareEntries: [],
      closingCapital: new Prisma.Decimal('100000'),
      closingProfitShare: new Prisma.Decimal(0),
    });
    expect(dto.capitalEntries[0]?.runningBalance).toBe('100000.00');
    expect(dto.closingProfitShare).toBe('0.00');
  });
});
