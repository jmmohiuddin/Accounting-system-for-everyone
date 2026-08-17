import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  buildBillRecordLines,
  buildPaymentSettlementLines,
} from '../../../src/services/vendor-due-service/accrual-posting.js';
import type { JournalLineInput } from '../../../src/services/journal-posting/types.js';

/**
 * R-06 for the payables side — the mirror of
 * client-due-service/accrual-posting.pure.test.ts, DB-free for the same
 * reason: a pure rule proved against hand-computed arithmetic cannot pass
 * for the wrong reason.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

const AP = 'account-accounts-payable';
const EXPENSE = 'account-professional-fees';
const BANK_GL = 'account-bank-gl';
const MONEY = 'money-account-1';

function totals(lines: JournalLineInput[]): { debit: string; credit: string } {
  let debit = new Prisma.Decimal(0);
  let credit = new Prisma.Decimal(0);
  for (const line of lines) {
    debit = debit.plus(new Prisma.Decimal(line.debit ?? 0));
    credit = credit.plus(new Prisma.Decimal(line.credit ?? 0));
  }
  return { debit: debit.toFixed(2), credit: credit.toFixed(2) };
}

describe('buildBillRecordLines — bill recorded (received, will pay later)', () => {
  it('debits the expense category and credits Accounts Payable', () => {
    // Hand-computed: a 1000.00 bill. No VAT step exists on the payables
    // side (founder decision 2026-07-23), so the payable equals the
    // subtotal exactly and there is nothing to round.
    const lines = buildBillRecordLines(d('1000.00'), EXPENSE, AP);

    expect(lines).toEqual([
      { accountId: EXPENSE, debit: d('1000.00') },
      { accountId: AP, credit: d('1000.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '1000.00', credit: '1000.00' });
  });

  it('never touches a money location — no cash has left yet', () => {
    // This is what makes the expense ACCRUED rather than paid: it is
    // recognized when the obligation arises, with no cash involved.
    const lines = buildBillRecordLines(d('1000.00'), EXPENSE, AP);
    expect(lines.every((line) => line.moneyAccountId === undefined)).toBe(true);
  });
});

describe('buildPaymentSettlementLines — paid a supplier bill', () => {
  it('debits Accounts Payable and credits the money location, posting NO expense (AC-111)', () => {
    // Hand-computed: 1000.00 paid settles 1000.00 of payable. Both sides
    // of the Balance Sheet shrink and the P&L does not move — the cost was
    // recognized when the bill was recorded.
    const lines = buildPaymentSettlementLines(d('1000.00'), AP, BANK_GL, MONEY);

    expect(lines).toEqual([
      { accountId: AP, debit: d('1000.00') },
      { accountId: BANK_GL, credit: d('1000.00'), moneyAccountId: MONEY },
    ]);
    expect(totals(lines)).toEqual({ debit: '1000.00', credit: '1000.00' });

    // The assertion the conversion exists for on this side.
    expect(lines.map((line) => line.accountId)).not.toContain(EXPENSE);
  });

  it('still names the Money Location, so BR-19 can reject an overdraw', () => {
    // The money line is byte-for-byte what the old cash-basis posting
    // produced, which is why Trigger 3's insufficient-funds rejection is
    // unchanged by the accrual conversion.
    const lines = buildPaymentSettlementLines(d('250.00'), AP, BANK_GL, MONEY);
    expect(lines[1]!.moneyAccountId).toBe(MONEY);
  });
});
