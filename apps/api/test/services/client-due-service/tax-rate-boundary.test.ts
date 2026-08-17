import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { salesTaxRate } from '../../../src/config/tax-policy.js';
import {
  computeSubtotal,
  computeVatAmount,
} from '../../../src/services/client-due-service/due-calculation.js';
import { buildInvoiceIssueLines } from '../../../src/services/client-due-service/accrual-posting.js';
import type { JournalLineInput } from '../../../src/services/journal-posting/types.js';

/**
 * THE PROOF THAT NO POSTED AMOUNT CHANGED (FR-210, partially closed).
 *
 * The calculation module no longer knows a tax rate; it is handed one, and
 * the value lives in `src/config/tax-policy.ts`. That was a refactor of
 * WHERE THE NUMBER COMES FROM, never of the number, and the constraint on
 * the change was that no invoice this system posts may differ by a cent.
 *
 * Scope note, so nothing here is read as more than it is: the rate moved
 * only one layer up and still originates inside the accounting core
 * (`client-due.service.ts` imports it). FR-210 is fully satisfied only once
 * the M22 tax module supplies the tax AMOUNT as an input (FR-211, FR-213).
 * `src/config/tax-policy.ts` states that remaining step.
 *
 * This file proves it the only way worth trusting: it reimplements the OLD
 * rule inline — the literal `new Prisma.Decimal('0.05')` that used to be
 * exported from `due-calculation.ts` as `VAT_RATE`, applied exactly as it
 * used to be — runs both paths over the same invoices, and requires the
 * resulting JOURNAL LINE ARRAYS to be equal. Not just the VAT figure: the
 * whole posted entry, account by account, side by side, amount by amount.
 *
 * If someone later changes the configured rate, these tests fail loudly and
 * correctly — because that WOULD change what invoices post, which is a
 * business decision, not a refactor.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/** VAT_RATE exactly as `due-calculation.ts` used to declare it, kept here
 * as the frozen "before" side of the comparison. This is the only place in
 * the repository that still spells a jurisdiction's rate inside the
 * accounting code, and it is a test fixture whose entire job is to be the
 * thing the production path is checked against. */
const OLD_VAT_RATE = new Prisma.Decimal('0.05');

/** `computeVatAmount` exactly as it used to be — rate baked in, two
 * arguments. */
function oldComputeVatAmount(subtotal: Prisma.Decimal, vatExempt: boolean): Prisma.Decimal {
  if (vatExempt) return new Prisma.Decimal(0);
  return subtotal.times(OLD_VAT_RATE).toDecimalPlaces(2);
}

const AR = 'account-accounts-receivable';
const VAT = 'account-vat-payable';
const REVENUE = 'account-project-revenue';
const CONSULTING = 'account-consulting-revenue';

/**
 * Real invoices, chosen to cover every arithmetic corner the rate touches:
 * a round amount, an amount whose 5% needs rounding UP, one that needs
 * rounding DOWN, an exempt invoice, a multi-line invoice that merges two
 * revenue accounts, a sub-cent-sensitive amount, and a large one.
 */
const INVOICES: { label: string; lines: string[]; vatExempt: boolean }[] = [
  { label: 'round 1000.00', lines: ['1000.00'], vatExempt: false },
  { label: 'rounds up: 333.33 x 5% = 16.6665', lines: ['333.33'], vatExempt: false },
  { label: 'rounds down: 100.01 x 5% = 5.0005', lines: ['100.01'], vatExempt: false },
  { label: 'half-cent boundary: 0.10 x 5% = 0.005', lines: ['0.10'], vatExempt: false },
  { label: 'smallest possible: 0.01 x 5% = 0.0005', lines: ['0.01'], vatExempt: false },
  { label: 'exempt', lines: ['5000.00'], vatExempt: true },
  { label: 'multi-line, one account', lines: ['600.00', '150.00'], vatExempt: false },
  { label: 'large: 9876543.21', lines: ['9876543.21'], vatExempt: false },
];

describe('FR-210 refactor posts byte-identical lines to the rate it replaced', () => {
  for (const { label, lines, vatExempt } of INVOICES) {
    it(`${label}: identical VAT amount`, () => {
      const subtotal = computeSubtotal(lines.map((amount) => ({ amount })));

      const before = oldComputeVatAmount(subtotal, vatExempt);
      const after = computeVatAmount(subtotal, vatExempt, salesTaxRate());

      // toFixed(4), not toFixed(2): comparing at greater precision than the
      // figure is stored at means a difference too small to show up on an
      // invoice still fails this test.
      expect(after.toFixed(4)).toBe(before.toFixed(4));
    });

    it(`${label}: identical posted journal lines`, () => {
      const subtotal = computeSubtotal(lines.map((amount) => ({ amount })));
      const revenueLines = lines.map((amount) => ({
        amount: d(amount),
        revenueAccountId: REVENUE,
      }));

      const beforeVat = oldComputeVatAmount(subtotal, vatExempt);
      const afterVat = computeVatAmount(subtotal, vatExempt, salesTaxRate());

      const accounts = {
        receivableAccountId: AR,
        // Resolved only when there is VAT to split off, exactly as
        // client-due.service.ts does it.
        taxPayableAccountId: beforeVat.greaterThan(0) ? VAT : null,
      };

      const beforeLines = buildInvoiceIssueLines(revenueLines, beforeVat, accounts);
      const afterLines = buildInvoiceIssueLines(revenueLines, afterVat, {
        ...accounts,
        taxPayableAccountId: afterVat.greaterThan(0) ? VAT : null,
      });

      expect(afterLines).toEqual(beforeLines);
      // Same line count, same order, same sides — and balanced, which is
      // what the ledger will actually check.
      expect(totals(afterLines)).toEqual(totals(beforeLines));
      expect(totals(afterLines).debit).toBe(totals(afterLines).credit);
    });
  }

  it('a two-account invoice posts the same merged credits as before', () => {
    // Hand-computed: 600.00 + 250.00 + 150.00 = 1000.00 subtotal. VAT at
    // 5% = 50.00. AR debited 1050.00 gross. Project Revenue is credited
    // 600.00 + 150.00 = 750.00 as ONE merged line in first-appearance
    // order, Consulting Revenue 250.00, VAT Payable 50.00.
    //   debits 1050.00 = credits 750.00 + 250.00 + 50.00 = 1050.00
    const revenueLines = [
      { amount: d('600.00'), revenueAccountId: REVENUE },
      { amount: d('250.00'), revenueAccountId: CONSULTING },
      { amount: d('150.00'), revenueAccountId: REVENUE },
    ];
    const subtotal = d('1000.00');

    const posted = buildInvoiceIssueLines(
      revenueLines,
      computeVatAmount(subtotal, false, salesTaxRate()),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );

    expect(posted).toEqual([
      { accountId: AR, debit: d('1050.00') },
      { accountId: REVENUE, credit: d('750.00') },
      { accountId: CONSULTING, credit: d('250.00') },
      { accountId: VAT, credit: d('50.00') },
    ]);
    expect(totals(posted)).toEqual({ debit: '1050.00', credit: '1050.00' });

    // And identical to what the old baked-in rate produced.
    expect(posted).toEqual(
      buildInvoiceIssueLines(revenueLines, oldComputeVatAmount(subtotal, false), {
        receivableAccountId: AR,
        taxPayableAccountId: VAT,
      }),
    );
  });
});

describe('the calculation module now has no opinion about the rate', () => {
  it('a different rate flows all the way through to the posted lines', () => {
    // The capability the old code did not have: nothing in
    // due-calculation.ts or accrual-posting.ts has to change to charge a
    // different jurisdiction's tax. That is the part of FR-210 this work
    // genuinely closed — not the whole of it (see the file comment).
    //
    // Hand-computed at 15%: subtotal 1000.00, VAT 150.00, gross 1150.00.
    //   Dr Accounts Receivable  1,150.00
    //     Cr Project Revenue     1,000.00
    //     Cr VAT Payable           150.00
    //   debits 1150.00 = credits 1150.00
    const posted = buildInvoiceIssueLines(
      [{ amount: d('1000.00'), revenueAccountId: REVENUE }],
      computeVatAmount(d('1000.00'), false, d('0.15')),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );

    expect(posted).toEqual([
      { accountId: AR, debit: d('1150.00') },
      { accountId: REVENUE, credit: d('1000.00') },
      { accountId: VAT, credit: d('150.00') },
    ]);
    expect(totals(posted)).toEqual({ debit: '1150.00', credit: '1150.00' });
  });

  it('two rates on one invoice already work — FR-71 is now only a plumbing job', () => {
    // Per-line tax was blocked by the single module-level VAT_RATE. It no
    // longer is: nothing here required a change to the posting rules.
    //
    // Hand-computed: line A 1000.00 at 5% = 50.00; line B 500.00 at 15% =
    // 75.00. Subtotal 1500.00, tax 125.00, gross 1625.00.
    //   Dr Accounts Receivable  1,625.00
    //     Cr Project Revenue     1,000.00
    //     Cr Consulting Revenue    500.00
    //     Cr VAT Payable           125.00
    //   debits 1625.00 = credits 1625.00
    const taxA = computeVatAmount(d('1000.00'), false, d('0.05'));
    const taxB = computeVatAmount(d('500.00'), false, d('0.15'));
    expect(taxA.toFixed(2)).toBe('50.00');
    expect(taxB.toFixed(2)).toBe('75.00');

    const posted = buildInvoiceIssueLines(
      [
        { amount: d('1000.00'), revenueAccountId: REVENUE },
        { amount: d('500.00'), revenueAccountId: CONSULTING },
      ],
      taxA.plus(taxB),
      { receivableAccountId: AR, taxPayableAccountId: VAT },
    );

    expect(posted).toEqual([
      { accountId: AR, debit: d('1625.00') },
      { accountId: REVENUE, credit: d('1000.00') },
      { accountId: CONSULTING, credit: d('500.00') },
      { accountId: VAT, credit: d('125.00') },
    ]);
    expect(totals(posted)).toEqual({ debit: '1625.00', credit: '1625.00' });
  });
});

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
