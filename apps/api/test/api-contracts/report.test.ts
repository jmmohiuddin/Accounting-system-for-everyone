import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  toFounderEquityStatementDto,
  toStatementDisplay,
  toTrialBalanceDto,
} from '../../src/api-contracts/report.js';
import {
  TRIAL_BALANCE_LIMITATIONS,
  makeHeader,
} from '../../src/services/report-service/statement-support.js';

describe('toTrialBalanceDto', () => {
  it('serializes totals and per-line debit/credit as fixed 2dp strings', () => {
    const dto = toTrialBalanceDto({
      header: makeHeader({
        statement: 'TRIAL_BALANCE',
        title: 'Adjusted Trial Balance',
        asOf: new Date('2026-01-31'),
        basis: 'ACCRUAL',
        generatedAt: new Date('2026-02-01'),
      }),
      asOf: new Date('2026-01-31'),
      scope: 'ADJUSTED',
      lines: [
        {
          accountId: '018f4d3a-0000-7000-8000-000000000001',
          accountCode: '1100',
          accountName: 'Bank Account(s)',
          type: 'ASSET',
          debitBalance: new Prisma.Decimal('100000'),
          creditBalance: new Prisma.Decimal(0),
          isAbnormal: false,
          abnormalExplanation: null,
        },
      ],
      totalDebit: new Prisma.Decimal('100000'),
      totalCredit: new Prisma.Decimal('100000'),
      balanced: true,
      verdict: 'Balanced.',
      limitations: TRIAL_BALANCE_LIMITATIONS,
    });
    expect(dto.lines[0]?.debitBalance).toBe('100000.00');
    expect(dto.totalDebit).toBe('100000.00');
    expect(dto.balanced).toBe(true);
    // FR-63 travels with the report, not as a caption a client remembers
    // to add.
    expect(dto.limitations.cannotCatch).toHaveLength(3);
    // §16.6: every statement states its basis and when it was generated.
    expect(dto.header.basis).toBe('ACCRUAL');
    expect(dto.header.generatedAt).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('toStatementDisplay (RS-11 / GAC-11)', () => {
  it('renders negatives in parentheses and positives plainly, always at 2dp', () => {
    expect(toStatementDisplay(new Prisma.Decimal('-1234.5'))).toBe('(1234.50)');
    expect(toStatementDisplay(new Prisma.Decimal('1234.5'))).toBe('1234.50');
    expect(toStatementDisplay(new Prisma.Decimal(0))).toBe('0.00');
    // Never "(0.00)" — a value that rounds to zero reads as zero.
    expect(toStatementDisplay(new Prisma.Decimal('-0'))).toBe('0.00');
    expect(toStatementDisplay(null)).toBe('0.00');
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
