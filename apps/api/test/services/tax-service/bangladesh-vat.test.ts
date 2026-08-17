import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { bangladeshVat } from '../../../src/services/tax-service/bangladesh-vat.js';
import { activeTaxModule } from '../../../src/services/tax-service/tax-service.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

const JAN_2026 = new Date(Date.UTC(2026, 0, 15));

/**
 * FR-212 — Bangladesh VAT as a MODULE, with every figure hand-computed
 * (R-06).
 *
 * The rate is 5% and every expected amount below is written as a literal
 * worked out by hand, never as `subtotal * rate` re-derived in the test —
 * a test that recomputes the implementation's own formula proves only that
 * multiplication is deterministic.
 */
describe('bangladeshVat.computeSalesTax', () => {
  describe('the amount (R-06, hand-computed at 5%)', () => {
    it('taxes a whole amount', () => {
      // 1,000.00 x 5% = 50.00
      const result = bangladeshVat.computeSalesTax({
        taxableAmount: d('1000.00'),
        exempt: false,
        onDate: JAN_2026,
      });
      expect(result.amount.toFixed(2)).toBe('50.00');
      expect(result.rate.toFixed(4)).toBe('0.0500');
      expect(result.treatment).toBe('STANDARD');
    });

    it('rounds half up at the paisa', () => {
      // 333.33 x 5% = 16.6665, which rounds to 16.67 — the corner the old
      // `computeVatAmount` was pinned on, preserved exactly.
      expect(
        bangladeshVat
          .computeSalesTax({ taxableAmount: d('333.33'), exempt: false, onDate: JAN_2026 })
          .amount.toFixed(2),
      ).toBe('16.67');
      // 999.99 x 5% = 49.9995 -> 50.00
      expect(
        bangladeshVat
          .computeSalesTax({ taxableAmount: d('999.99'), exempt: false, onDate: JAN_2026 })
          .amount.toFixed(2),
      ).toBe('50.00');
      // 0.10 x 5% = 0.005 -> 0.01, the smallest amount that produces any
      // tax at all.
      expect(
        bangladeshVat
          .computeSalesTax({ taxableAmount: d('0.10'), exempt: false, onDate: JAN_2026 })
          .amount.toFixed(2),
      ).toBe('0.01');
    });

    it('taxes zero as zero rather than refusing it', () => {
      // A zero-value invoice is unusual but not malformed, and the module
      // must not be the thing that decides it is.
      const result = bangladeshVat.computeSalesTax({
        taxableAmount: d('0.00'),
        exempt: false,
        onDate: JAN_2026,
      });
      expect(result.amount.toFixed(2)).toBe('0.00');
      expect(result.treatment).toBe('STANDARD');
    });
  });

  describe('exemption (BR-15)', () => {
    it('is zero, and still reports the rate it was exempted from', () => {
      const result = bangladeshVat.computeSalesTax({
        taxableAmount: d('1000.00'),
        exempt: true,
        exemptReason: 'Export supply',
        onDate: JAN_2026,
      });
      expect(result.amount.toFixed(2)).toBe('0.00');
      expect(result.treatment).toBe('EXEMPT');
      // "Exempt from 5%" is reviewable in a way that a bare "exempt" is
      // not — a reader can see what was given up.
      expect(result.rate.toFixed(4)).toBe('0.0500');
      expect(result.explanation).toBe(
        'Exempt from the 5% VAT that would otherwise apply: Export supply.',
      );
    });

    it('reads sensibly when no reason is supplied', () => {
      // The service layer enforces BR-15's mandatory reason; the module
      // must not produce a dangling sentence when called without one.
      expect(
        bangladeshVat.computeSalesTax({
          taxableAmount: d('1000.00'),
          exempt: true,
          onDate: JAN_2026,
        }).explanation,
      ).toBe('Exempt from the 5% VAT that would otherwise apply.');
    });

    it('beats the amount: an exempt supply is zero however large', () => {
      expect(
        bangladeshVat
          .computeSalesTax({ taxableAmount: d('9999999.99'), exempt: true, onDate: JAN_2026 })
          .amount.toFixed(2),
      ).toBe('0.00');
    });
  });

  describe('the rate is dated, not constant', () => {
    it('applies the rate in force on the date of supply', () => {
      // One rate on record today, so every date answers 5% — the assertion
      // that matters is that the DATE is consulted at all, which is what
      // makes adding a second rate a data change rather than a code change.
      for (const date of [
        new Date(Date.UTC(2020, 5, 1)),
        new Date(Date.UTC(2026, 0, 1)),
        new Date(Date.UTC(2030, 11, 31)),
      ]) {
        expect(
          bangladeshVat
            .computeSalesTax({ taxableAmount: d('100.00'), exempt: false, onDate: date })
            .rate.toFixed(4),
        ).toBe('0.0500');
      }
    });

    it('taxes a back-dated invoice at the same figure as a current one', () => {
      // The property a dated rate exists to protect: reissuing or
      // recomputing an old invoice must not apply a newer rate to it. With
      // one rate on record this is trivially true, and it is asserted now
      // so that adding a second rate without preserving it fails here.
      const backDated = bangladeshVat.computeSalesTax({
        taxableAmount: d('1000.00'),
        exempt: false,
        onDate: new Date(Date.UTC(2021, 2, 3)),
      });
      expect(backDated.amount.toFixed(2)).toBe('50.00');
    });
  });

  describe('what it refuses', () => {
    it('refuses a negative taxable amount rather than returning a negative tax', () => {
      // A negative tax would credit TAX_PAYABLE the wrong way round and the
      // entry would still balance — wrong and invisible, which is why this
      // throws instead of clamping.
      expect(() =>
        bangladeshVat.computeSalesTax({
          taxableAmount: d('-100.00'),
          exempt: false,
          onDate: JAN_2026,
        }),
      ).toThrow(/negative/i);
    });
  });

  describe('the explanation', () => {
    it('states the rate and the amount it was applied to', () => {
      expect(
        bangladeshVat.computeSalesTax({
          taxableAmount: d('1000.00'),
          exempt: false,
          onDate: JAN_2026,
        }).explanation,
      ).toBe('5% VAT on 1000.00.');
    });

    it('never renders the rate as a false precision', () => {
      // 0.05 is "5%", not "5.00%" — the trailing zeros would claim an
      // accuracy the rate does not have.
      const result = bangladeshVat.computeSalesTax({
        taxableAmount: d('100.00'),
        exempt: false,
        onDate: JAN_2026,
      });
      expect(result.explanation).toContain('5%');
      expect(result.explanation).not.toContain('5.00%');
    });
  });
});

describe('activeTaxModule (FR-211)', () => {
  it('is Bangladesh VAT, and names itself', () => {
    expect(activeTaxModule()).toBe(bangladeshVat);
    expect(activeTaxModule().jurisdiction).toBe('Bangladesh VAT');
  });
});
