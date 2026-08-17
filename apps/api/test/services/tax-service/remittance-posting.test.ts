import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { buildVatRemittanceLines } from '../../../src/services/tax-service/remittance-posting.js';
import type { JournalLineInput } from '../../../src/services/journal-posting/types.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

const TAX_PAYABLE = 'account-vat-payable';
const BANK_GL = 'account-bank-gl';
const BANK_LOCATION = 'money-account-bank';

const ACCOUNTS = {
  taxPayableAccountId: TAX_PAYABLE,
  moneyGLAccountId: BANK_GL,
  moneyAccountId: BANK_LOCATION,
};

/** Debit and credit totals, as strings, so a balance assertion reads as
 * the accounting statement it is rather than as Decimal comparisons. */
function totals(lines: JournalLineInput[]): { debit: string; credit: string } {
  const sum = (pick: (l: JournalLineInput) => Prisma.Decimal | string | number | undefined) =>
    lines
      .reduce((acc, l) => acc.plus(new Prisma.Decimal(pick(l) ?? 0)), new Prisma.Decimal(0))
      .toFixed(2);
  return { debit: sum((l) => l.debit), credit: sum((l) => l.credit) };
}

/**
 * R-06 — exact debits and credits against hand-computed figures, asserted
 * as WHOLE LINE ARRAYS so a side swap cannot pass unnoticed.
 *
 * This is the posting that had no implementation anywhere in the codebase:
 * every invoice credits the tax payable account and nothing ever debited
 * it, so the liability grew forever and a filed return could never be paid.
 */
describe('buildVatRemittanceLines', () => {
  describe('the business owes (the ordinary case)', () => {
    it('debits Tax Payable and credits the money location, for the net position', () => {
      // HAND-COMPUTED. Net position 8,000.00 owed:
      //   Dr VAT Payable   8,000.00     (the liability is discharged)
      //     Cr Bank          8,000.00   (cash leaves)
      //   debits 8,000.00 = credits 8,000.00
      const lines = buildVatRemittanceLines(d('8000.00'), ACCOUNTS);

      expect(lines).toEqual([
        { accountId: TAX_PAYABLE, debit: d('8000.00') },
        { accountId: BANK_GL, credit: d('8000.00'), moneyAccountId: BANK_LOCATION },
      ]);
      expect(totals(lines)).toEqual({ debit: '8000.00', credit: '8000.00' });
    });

    it('stamps the money line with the Money Location it moved through', () => {
      // Architecture §2.2 — without this the payment reconciles against no
      // account and the money location's balance silently disagrees with
      // the GL account behind it.
      const [, moneyLine] = buildVatRemittanceLines(d('100.00'), ACCOUNTS);
      expect(moneyLine!.moneyAccountId).toBe(BANK_LOCATION);
    });

    it('never stamps the Tax Payable line with a Money Location', () => {
      // The liability side is not a movement of money through a location;
      // stamping it would double-count the payment against that location.
      const [taxLine] = buildVatRemittanceLines(d('100.00'), ACCOUNTS);
      expect(taxLine!.moneyAccountId).toBeUndefined();
    });

    it('carries the paisa exactly', () => {
      // Net positions are not round. 12,345.67 posts as 12,345.67 on both
      // sides — no rounding happens here, because nothing is divided.
      const lines = buildVatRemittanceLines(d('12345.67'), ACCOUNTS);
      expect(totals(lines)).toEqual({ debit: '12345.67', credit: '12345.67' });
    });
  });

  describe('the authority owes (a refund period)', () => {
    it('reverses both sides: debit the money location, credit Tax Payable', () => {
      // HAND-COMPUTED. Net position −2,500.00 — input VAT exceeded output
      // VAT, so the authority refunds:
      //   Dr Bank          2,500.00     (cash arrives)
      //     Cr VAT Payable   2,500.00   (clearing the debit balance the
      //                                  refund-due period left there)
      //   debits 2,500.00 = credits 2,500.00
      const lines = buildVatRemittanceLines(d('-2500.00'), ACCOUNTS);

      expect(lines).toEqual([
        { accountId: BANK_GL, debit: d('2500.00'), moneyAccountId: BANK_LOCATION },
        { accountId: TAX_PAYABLE, credit: d('2500.00') },
      ]);
      expect(totals(lines)).toEqual({ debit: '2500.00', credit: '2500.00' });
    });

    it('posts the magnitude, never a negative amount on a line', () => {
      // A negative debit balances arithmetically and is rejected by V-02,
      // correctly — the SIDE carries the direction, not the sign.
      for (const line of buildVatRemittanceLines(d('-2500.00'), ACCOUNTS)) {
        const amount = new Prisma.Decimal(line.debit ?? line.credit ?? 0);
        expect(amount.isNegative()).toBe(false);
      }
    });

    it('is the same two accounts as a payment, with the sides swapped', () => {
      // The property that makes this one rule rather than two: the accounts
      // do not change, only which side each is on.
      const owed = buildVatRemittanceLines(d('500.00'), ACCOUNTS);
      const refunded = buildVatRemittanceLines(d('-500.00'), ACCOUNTS);

      expect(new Set(owed.map((l) => l.accountId))).toEqual(
        new Set(refunded.map((l) => l.accountId)),
      );
      // Tax Payable is debited on a payment and credited on a refund.
      expect(owed.find((l) => l.accountId === TAX_PAYABLE)!.debit).toBeDefined();
      expect(refunded.find((l) => l.accountId === TAX_PAYABLE)!.credit).toBeDefined();
    });
  });

  describe('a nil return', () => {
    it('refuses rather than posting two zero lines', () => {
      // Filing a nil return is ordinary; posting an entry for it is not.
      // V-02 rejects an all-zero entry anyway, and an entry saying money
      // moved when none did would be worse than no entry. The caller marks
      // the period filed without one.
      expect(() => buildVatRemittanceLines(d('0.00'), ACCOUNTS)).toThrow(/nil VAT return/i);
    });
  });

  describe('every case balances', () => {
    it('debits equal credits for every net position, either direction', () => {
      // The invariant JournalPostingService will enforce (V-03) asserted at
      // the source, across the sign boundary and the awkward magnitudes.
      for (const net of ['0.01', '-0.01', '1.00', '-1.00', '99999.99', '-99999.99', '12345.67']) {
        const lines = buildVatRemittanceLines(d(net), ACCOUNTS);
        const { debit, credit } = totals(lines);
        expect(debit).toBe(credit);
        expect(lines).toHaveLength(2);
      }
    });
  });
});
