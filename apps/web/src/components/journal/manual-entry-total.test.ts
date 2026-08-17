import { describe, expect, it } from 'vitest';
import { manualEntryTotals, paisaToMoneyString, toPaisa } from './manual-entry-total.js';

/**
 * The running total under the manual entry form. It is a display aid and the
 * server decides whether an entry balances — but a display aid that lies is
 * worse than none, so the arithmetic itself is pinned here.
 */

describe('toPaisa', () => {
  it('reads a whole taka, one place and two places', () => {
    expect(toPaisa('1')).toBe(100n);
    expect(toPaisa('1.5')).toBe(150n);
    expect(toPaisa('1.05')).toBe(105n);
    expect(toPaisa('0.01')).toBe(1n);
    expect(toPaisa('  12.34  ')).toBe(1234n);
  });

  it('refuses anything that is not a plain non-negative 2dp decimal', () => {
    for (const bad of ['', '-1.00', '1.234', 'abc', '1,000.00', '1.', '.5', '৳ 5']) {
      expect(toPaisa(bad), bad).toBeNull();
    }
  });

  it('is exact past the range a float can hold', () => {
    // 2^53 paisa is about ৳ 90,07,19,92,54,74,099. A Number-based total
    // starts losing paisa here; BigInt does not.
    expect(toPaisa('90071992547409.93')).toBe(9007199254740993n);
  });
});

describe('paisaToMoneyString', () => {
  it('always renders two decimal places, so the result can go straight to formatMoney', () => {
    expect(paisaToMoneyString(0n)).toBe('0.00');
    expect(paisaToMoneyString(5n)).toBe('0.05');
    expect(paisaToMoneyString(150n)).toBe('1.50');
    expect(paisaToMoneyString(123456n)).toBe('1234.56');
  });
});

describe('manualEntryTotals', () => {
  it('sums each side independently and reports them apart', () => {
    const totals = manualEntryTotals([
      { debit: '300.00', credit: '' },
      { debit: '900.00', credit: '' },
      { debit: '', credit: '1100.00' },
    ]);
    expect(totals.debit).toBe('1200.00');
    expect(totals.credit).toBe('1100.00');
    expect(totals.difference).toBe('100.00');
    expect(totals.heavierSide).toBe('debit');
    expect(totals.balanced).toBe(false);
  });

  it('names the credit side when the credits are higher', () => {
    const totals = manualEntryTotals([
      { debit: '10.00', credit: '' },
      { debit: '', credit: '25.50' },
    ]);
    expect(totals.heavierSide).toBe('credit');
    expect(totals.difference).toBe('15.50');
  });

  it('balances a compound entry exactly', () => {
    const totals = manualEntryTotals([
      { debit: '300.00', credit: '' },
      { debit: '900.00', credit: '' },
      { debit: '', credit: '1200.00' },
    ]);
    expect(totals.debit).toBe('1200.00');
    expect(totals.credit).toBe('1200.00');
    expect(totals.difference).toBe('0.00');
    expect(totals.heavierSide).toBeNull();
    expect(totals.balanced).toBe(true);
  });

  it('balances amounts a float would get wrong', () => {
    // 0.1 + 0.2 !== 0.3 in IEEE 754. A Number-based total would report this
    // entry as out of balance by ৳ 0.00 — the running total contradicting
    // itself on screen.
    const totals = manualEntryTotals([
      { debit: '0.10', credit: '' },
      { debit: '0.20', credit: '' },
      { debit: '', credit: '0.30' },
    ]);
    expect(totals.difference).toBe('0.00');
    expect(totals.balanced).toBe(true);
  });

  it('does not call an empty form balanced', () => {
    const totals = manualEntryTotals([
      { debit: '', credit: '' },
      { debit: '', credit: '' },
    ]);
    expect(totals.debit).toBe('0.00');
    expect(totals.balanced).toBe(false);
    expect(totals.heavierSide).toBeNull();
  });

  it('does not call an all-zero entry balanced — it records nothing', () => {
    const totals = manualEntryTotals([
      { debit: '0.00', credit: '' },
      { debit: '', credit: '0.00' },
    ]);
    expect(totals.heavierSide).toBeNull();
    expect(totals.balanced).toBe(false);
  });

  it('flags an amount it cannot read rather than quietly leaving it out', () => {
    const totals = manualEntryTotals([
      { debit: '10.00', credit: '' },
      { debit: '', credit: 'ten' },
    ]);
    expect(totals.hasUnreadableAmount).toBe(true);
    expect(totals.balanced).toBe(false);
  });

  it('treats a blank field as the other side of the line, not as a mistake', () => {
    const totals = manualEntryTotals([
      { debit: '10.00', credit: '' },
      { debit: '', credit: '10.00' },
    ]);
    expect(totals.hasUnreadableAmount).toBe(false);
    expect(totals.balanced).toBe(true);
  });
});
