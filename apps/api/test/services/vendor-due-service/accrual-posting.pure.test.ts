import { describe, expect, it } from 'vitest';
import { Prisma, VendorCreditNoteKind } from '@prisma/client';
import {
  VENDOR_CREDIT_NOTE_ACCOUNT_ROLE,
  VENDOR_CREDIT_NOTE_ENTRY_TYPE,
  buildBillRecordLines,
  buildPaymentSettlementLines,
  buildVendorCreditNoteLines,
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
const PURCHASE_RETURNS = 'account-purchase-returns';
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

describe('buildVendorCreditNoteLines — a vendor credit note (FR-87)', () => {
  it('debits Accounts Payable and credits the contra-expense account', () => {
    // Hand-computed: ৳2,000.00 of goods returned against a bill. What the
    // business owes falls by 2,000.00, and 2,000.00 of cost is credited
    // back in the CURRENT period. No money moves.
    const lines = buildVendorCreditNoteLines(d('2000.00'), AP, PURCHASE_RETURNS);

    expect(lines).toEqual([
      { accountId: AP, debit: d('2000.00') },
      { accountId: PURCHASE_RETURNS, credit: d('2000.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '2000.00', credit: '2000.00' });
  });

  it('NEVER touches the original expense account', () => {
    // The assertion this rule exists for, and the one a well-meaning
    // "simplification" would break. Crediting the account the bill
    // originally hit would restate a period that may already be closed —
    // and would erase the difference between "billed 10,000, returned
    // 2,000" and "billed 8,000".
    const lines = buildVendorCreditNoteLines(d('2000.00'), AP, PURCHASE_RETURNS);
    expect(lines.map((line) => line.accountId)).not.toContain(EXPENSE);
  });

  it('moves no money location, because no money moves', () => {
    const lines = buildVendorCreditNoteLines(d('2000.00'), AP, PURCHASE_RETURNS);
    expect(lines.every((line) => line.moneyAccountId === undefined)).toBe(true);
    expect(lines.map((line) => line.accountId)).not.toContain(BANK_GL);
  });

  it('debits AP — the opposite side from the receivables twin, because AP is credit-normal', () => {
    // The mirror is not a copy. A receivables credit note CREDITS Accounts
    // Receivable (debit-normal, so a credit reduces it); this DEBITS
    // Accounts Payable (credit-normal, so a debit reduces it). Both reduce
    // what is owed; the sides are opposite because the accounts are.
    const lines = buildVendorCreditNoteLines(d('1.00'), AP, PURCHASE_RETURNS);
    expect(lines[0]).toEqual({ accountId: AP, debit: d('1.00') });
  });
});

describe('the vendor credit note maps (FR-87)', () => {
  it('routes each kind to its own contra-expense role, by role and never by code', () => {
    expect(VENDOR_CREDIT_NOTE_ACCOUNT_ROLE).toEqual({
      PURCHASE_RETURN: 'PURCHASE_RETURNS',
      PURCHASE_DISCOUNT: 'PURCHASE_DISCOUNTS',
    });
  });

  it('posts both kinds as EXPENSE, following the account family they touch', () => {
    expect(VENDOR_CREDIT_NOTE_ENTRY_TYPE).toEqual({
      PURCHASE_RETURN: 'EXPENSE',
      PURCHASE_DISCOUNT: 'EXPENSE',
    });
  });

  it('covers every kind the enum declares, so a new one cannot be forgotten', () => {
    // The same completeness guard as Trigger 2's allow-list: a map keyed by
    // a hand-written literal says nothing about a member added later, and
    // `resolve(undefined)` at runtime is a poor way to find out.
    const kinds = Object.values(VendorCreditNoteKind).sort();
    expect(Object.keys(VENDOR_CREDIT_NOTE_ACCOUNT_ROLE).sort()).toEqual(kinds);
    expect(Object.keys(VENDOR_CREDIT_NOTE_ENTRY_TYPE).sort()).toEqual(kinds);
  });
});
