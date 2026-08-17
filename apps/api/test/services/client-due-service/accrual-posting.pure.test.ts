import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  CREDIT_NOTE_ACCOUNT_ROLE,
  CREDIT_NOTE_ENTRY_TYPE,
  buildCreditNoteLines,
  buildInvoiceIssueLines,
  buildReceiptSettlementLines,
} from '../../../src/services/client-due-service/accrual-posting.js';
import type { JournalLineInput } from '../../../src/services/journal-posting/types.js';

/**
 * R-06: no posting rule ships without a test asserting its exact debit and
 * credit treatment against a hand-computed expectation. This is that test
 * for the receivables side, and it is deliberately DB-free — the rules are
 * pure functions, so nothing here can pass for the wrong reason (a trigger
 * that happened to accept it, a fixture that happened to balance).
 *
 * Every figure below is worked out in the comment above the assertion. If
 * an implementation change makes one of them fail, the arithmetic in the
 * comment is the authority, not the code.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

const AR = 'account-accounts-receivable';
const VAT = 'account-vat-payable';
const REVENUE = 'account-project-revenue';
const CONSULTING = 'account-consulting-revenue';
const BANK_GL = 'account-bank-gl';
const MONEY = 'money-account-1';
const BAD_DEBT = 'account-bad-debt-expense';

/** Total debit and total credit across a proposed entry — the balance check
 * Trigger 1 (BR-01) will apply, re-derived here so a rule can be proved
 * balanced before any database is involved. */
function totals(lines: JournalLineInput[]): { debit: string; credit: string } {
  let debit = new Prisma.Decimal(0);
  let credit = new Prisma.Decimal(0);
  for (const line of lines) {
    debit = debit.plus(new Prisma.Decimal(line.debit ?? 0));
    credit = credit.plus(new Prisma.Decimal(line.credit ?? 0));
  }
  return { debit: debit.toFixed(2), credit: credit.toFixed(2) };
}

describe('buildInvoiceIssueLines — invoice issued (sold on credit)', () => {
  it('debits AR gross, credits revenue net, credits VAT Payable', () => {
    // Hand-computed: one line of 1000.00; VAT of 50.00 (the amount is an
    // INPUT here — FR-210, this module has never known a rate); gross owed
    // = 1050.00.
    const lines = buildInvoiceIssueLines(
      [{ amount: d('1000.00'), revenueAccountId: REVENUE }],
      d('50.00'),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );

    expect(lines).toEqual([
      { accountId: AR, debit: d('1050.00') },
      { accountId: REVENUE, credit: d('1000.00') },
      { accountId: VAT, credit: d('50.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '1050.00', credit: '1050.00' });
  });

  it('puts the debit line first', () => {
    // Not cosmetic: Architecture's own worked examples list debit before
    // credit, and journal-posting.service.ts inserts lines in exactly the
    // order given.
    const lines = buildInvoiceIssueLines(
      [{ amount: d('100.00'), revenueAccountId: REVENUE }],
      d('5.00'),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );
    expect(lines[0]!.accountId).toBe(AR);
    expect(lines[0]!.debit).toBeDefined();
  });

  it('emits no VAT line when the invoice is exempt', () => {
    // Hand-computed: 500.00 subtotal, 0.00 VAT, so AR is debited 500.00 and
    // the whole of it is revenue.
    const lines = buildInvoiceIssueLines(
      [{ amount: d('500.00'), revenueAccountId: REVENUE }],
      d('0.00'),
      { receivableAccountId: AR, taxPayableAccountId: null },
    );

    expect(lines).toEqual([
      { accountId: AR, debit: d('500.00') },
      { accountId: REVENUE, credit: d('500.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '500.00', credit: '500.00' });
  });

  it('merges lines sharing a revenue account and keeps first-appearance order', () => {
    // Hand-computed: 600.00 + 150.00 = 750.00 to Project Revenue,
    // 250.00 to Consulting Revenue, subtotal 1000.00, VAT 50.00, AR
    // 1050.00. Project Revenue appears first in the input, so its merged
    // credit comes first.
    const lines = buildInvoiceIssueLines(
      [
        { amount: d('600.00'), revenueAccountId: REVENUE },
        { amount: d('250.00'), revenueAccountId: CONSULTING },
        { amount: d('150.00'), revenueAccountId: REVENUE },
      ],
      d('50.00'),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );

    expect(lines).toEqual([
      { accountId: AR, debit: d('1050.00') },
      { accountId: REVENUE, credit: d('750.00') },
      { accountId: CONSULTING, credit: d('250.00') },
      { accountId: VAT, credit: d('50.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '1050.00', credit: '1050.00' });
  });

  it('never touches a money location — no cash has moved', () => {
    const lines = buildInvoiceIssueLines(
      [{ amount: d('1000.00'), revenueAccountId: REVENUE }],
      d('50.00'),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );
    expect(lines.every((line) => line.moneyAccountId === undefined)).toBe(true);
  });

  it('balances to the cent on an amount whose VAT needed rounding', () => {
    // The rounding discipline, moved from the old receipt path: the VAT
    // portion is the rounded figure and the revenue side is derived by
    // SUBTRACTION, so the two always sum back to gross.
    //
    // Hand-computed: 333.33 x 5% = 16.6665, which computeVatAmount rounds
    // to 16.67. Gross = 333.33 + 16.67 = 350.00. Revenue = gross - VAT =
    // 333.33 exactly, never a second rounding of its own.
    const lines = buildInvoiceIssueLines(
      [{ amount: d('333.33'), revenueAccountId: REVENUE }],
      d('16.67'),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );

    expect(lines).toEqual([
      { accountId: AR, debit: d('350.00') },
      { accountId: REVENUE, credit: d('333.33') },
      { accountId: VAT, credit: d('16.67') },
    ]);
    expect(totals(lines)).toEqual({ debit: '350.00', credit: '350.00' });
  });
});

describe('buildReceiptSettlementLines — customer pays an invoice', () => {
  it('debits the money location and credits AR, and posts NO revenue (AC-106)', () => {
    // Hand-computed: 1050.00 received settles 1050.00 of receivable. Cash
    // rises, the receivable falls, and the P&L does not move — the revenue
    // was recognized when the invoice was issued.
    const lines = buildReceiptSettlementLines(d('1050.00'), BANK_GL, MONEY, AR);

    expect(lines).toEqual([
      { accountId: BANK_GL, debit: d('1050.00'), moneyAccountId: MONEY },
      { accountId: AR, credit: d('1050.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '1050.00', credit: '1050.00' });

    // The assertion this whole conversion exists for: no revenue account
    // and no VAT account appears anywhere in a settlement.
    expect(lines.map((line) => line.accountId)).not.toContain(REVENUE);
    expect(lines.map((line) => line.accountId)).not.toContain(VAT);
  });

  it('is identical in shape for a partial payment — settlements never split', () => {
    // Hand-computed: 400.00 of a 1050.00 invoice. Still two lines: a
    // settlement apportions nothing, because the revenue/VAT split is a
    // property of the invoice and was made at issue.
    const lines = buildReceiptSettlementLines(d('400.00'), BANK_GL, MONEY, AR);
    expect(lines).toEqual([
      { accountId: BANK_GL, debit: d('400.00'), moneyAccountId: MONEY },
      { accountId: AR, credit: d('400.00') },
    ]);
  });
});

describe('buildCreditNoteLines — bad debt, returns and discounts', () => {
  it('debits the contra account and credits AR, touching no money location', () => {
    // Hand-computed: 250.00 written off. The receivable falls 250.00 and an
    // expense of 250.00 is recognized. No cash moves.
    const lines = buildCreditNoteLines(d('250.00'), BAD_DEBT, AR);

    expect(lines).toEqual([
      { accountId: BAD_DEBT, debit: d('250.00') },
      { accountId: AR, credit: d('250.00') },
    ]);
    expect(totals(lines)).toEqual({ debit: '250.00', credit: '250.00' });
    expect(lines.every((line) => line.moneyAccountId === undefined)).toBe(true);
  });

  it('maps each kind to its own role and entry type', () => {
    // R-11: the mapping is to a ROLE, never to an account code — nothing in
    // accrual-posting.ts knows a four-digit code exists.
    expect(CREDIT_NOTE_ACCOUNT_ROLE).toEqual({
      BAD_DEBT_WRITE_OFF: 'BAD_DEBT_EXPENSE',
      SALES_RETURN: 'SALES_RETURNS',
      SALES_DISCOUNT: 'SALES_DISCOUNTS',
    });
    // A write-off raises an expense; a return or discount reduces revenue.
    expect(CREDIT_NOTE_ENTRY_TYPE).toEqual({
      BAD_DEBT_WRITE_OFF: 'EXPENSE',
      SALES_RETURN: 'REVENUE',
      SALES_DISCOUNT: 'REVENUE',
    });
  });
});
