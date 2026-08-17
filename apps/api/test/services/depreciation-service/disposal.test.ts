import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { computeDisposal } from '../../../src/services/depreciation-service/disposal.js';

/**
 * TR-DEP-03 / FR-115 — the disposal arithmetic, on its own.
 *
 * This is the function BOTH the preview endpoint and `disposeAsset` call,
 * which is the whole reason it is a pure function in its own file: a
 * preview that can differ from what posts is worse than no preview.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function lines(result: ReturnType<typeof computeDisposal>) {
  return result.lines.map((line) => ({
    label: line.label,
    side: line.side,
    amount: line.amount.toFixed(2),
  }));
}

describe('computeDisposal', () => {
  it('measures against BOOK VALUE, not cost — the AUD-07 case', () => {
    // HAND-COMPUTED. A van bought for 100,000.00, depreciated by 60,000.00,
    // sold for 50,000.00.
    //   book value = 100,000.00 − 60,000.00 = 40,000.00
    //   gain       = 50,000.00 − 40,000.00 = 10,000.00
    //
    // The old cost-based rule computed 50,000.00 − 100,000.00 = −50,000.00
    // and called a profitable sale a 50,000.00 loss.
    const result = computeDisposal(d('100000.00'), d('60000.00'), d('50000.00'));

    expect(result.netBookValue.toFixed(2)).toBe('40000.00');
    expect(result.gainLoss.toFixed(2)).toBe('10000.00');
    expect(result.outcome).toBe('GAIN');
  });

  it('builds the exact four-line shape TR-DEP-03 specifies', () => {
    const result = computeDisposal(d('100000.00'), d('60000.00'), d('50000.00'));

    // Dr cash for proceeds, Dr accumulated depreciation for its FULL
    // balance, Cr the asset at FULL cost, and the gain or loss as whatever
    // balances the entry.
    //   Dr 50,000.00 + Dr 60,000.00 = 110,000.00
    //   Cr 100,000.00 + Cr 10,000.00 = 110,000.00
    expect(lines(result)).toEqual([
      { label: 'Money received', side: 'DEBIT', amount: '50000.00' },
      { label: 'Accumulated depreciation removed', side: 'DEBIT', amount: '60000.00' },
      { label: 'Asset removed at cost', side: 'CREDIT', amount: '100000.00' },
      { label: 'Gain on disposal', side: 'CREDIT', amount: '10000.00' },
    ]);

    const debits = result.lines
      .filter((l) => l.side === 'DEBIT')
      .reduce((sum, l) => sum.plus(l.amount), new Prisma.Decimal(0));
    const credits = result.lines
      .filter((l) => l.side === 'CREDIT')
      .reduce((sum, l) => sum.plus(l.amount), new Prisma.Decimal(0));
    expect(debits.toFixed(2)).toBe(credits.toFixed(2));
  });

  it('a sale below book value is a LOSS of the shortfall only', () => {
    // HAND-COMPUTED. Book value 40,000.00, proceeds 25,000.00, loss
    // 15,000.00 — not the 75,000.00 measuring against cost would give.
    const result = computeDisposal(d('100000.00'), d('60000.00'), d('25000.00'));

    expect(result.gainLoss.toFixed(2)).toBe('-15000.00');
    expect(result.outcome).toBe('LOSS');
    expect(lines(result)).toEqual([
      { label: 'Money received', side: 'DEBIT', amount: '25000.00' },
      { label: 'Accumulated depreciation removed', side: 'DEBIT', amount: '60000.00' },
      { label: 'Asset removed at cost', side: 'CREDIT', amount: '100000.00' },
      { label: 'Loss on disposal', side: 'DEBIT', amount: '15000.00' },
    ]);
  });

  it('a sale at exactly book value produces NO fourth line — not a zero one', () => {
    // A zero-amount line is rejected by the posting gateway (V-02), and
    // "gain: 0.00" also says something slightly false: there was no gain,
    // not a gain of nothing.
    const result = computeDisposal(d('100000.00'), d('60000.00'), d('40000.00'));

    expect(result.outcome).toBe('NEITHER');
    expect(lines(result)).toEqual([
      { label: 'Money received', side: 'DEBIT', amount: '40000.00' },
      { label: 'Accumulated depreciation removed', side: 'DEBIT', amount: '60000.00' },
      { label: 'Asset removed at cost', side: 'CREDIT', amount: '100000.00' },
    ]);
  });

  it('scrapping a FULLY depreciated asset costs nothing', () => {
    // Book value 0.00, proceeds 0.00. The entry retires the asset and its
    // contra balance together and touches profit not at all — because the
    // cost was already expensed over the asset's life.
    //
    // The old rule posted the whole 100,000.00 as a LOSS here, expensing
    // the asset a second time.
    const result = computeDisposal(d('100000.00'), d('100000.00'), d('0.00'));

    expect(result.netBookValue.toFixed(2)).toBe('0.00');
    expect(result.outcome).toBe('NEITHER');
    expect(lines(result)).toEqual([
      { label: 'Accumulated depreciation removed', side: 'DEBIT', amount: '100000.00' },
      { label: 'Asset removed at cost', side: 'CREDIT', amount: '100000.00' },
    ]);
  });

  it('no money line when nothing was received', () => {
    const result = computeDisposal(d('10000.00'), d('0.00'), d('0.00'));

    expect(lines(result)).toEqual([
      { label: 'Asset removed at cost', side: 'CREDIT', amount: '10000.00' },
      { label: 'Loss on disposal', side: 'DEBIT', amount: '10000.00' },
    ]);
  });

  it('no accumulated-depreciation line when nothing has depreciated', () => {
    // The degenerate case that keeps an asset on method NONE working, and
    // the reason the book-value rule is a strict generalisation of the cost
    // rule rather than a replacement for it.
    const result = computeDisposal(d('10000.00'), d('0.00'), d('12000.00'));

    expect(lines(result)).toEqual([
      { label: 'Money received', side: 'DEBIT', amount: '12000.00' },
      { label: 'Asset removed at cost', side: 'CREDIT', amount: '10000.00' },
      { label: 'Gain on disposal', side: 'CREDIT', amount: '2000.00' },
    ]);
  });

  describe('the reasoning FR-115 requires be shown', () => {
    it('states the depreciation and the resulting book value, in steps', () => {
      const result = computeDisposal(d('100000.00'), d('60000.00'), d('50000.00'));

      expect(result.reasoning).toEqual([
        'You paid 100000.00 for it.',
        '60000.00 of that has already been written off as depreciation.',
        'So on the books it is worth 40000.00 today.',
        'You are receiving 50000.00, which is 10000.00 more than it was worth on the books — that difference is a gain.',
        'The gain or loss is not chosen — it is whatever amount makes the entry balance once the money, the depreciation and the cost are all removed.',
      ]);
    });

    it('says so plainly when nothing has been written off yet', () => {
      const result = computeDisposal(d('10000.00'), d('0.00'), d('3000.00'));

      expect(result.reasoning[1]).toBe('None of that has been written off as depreciation yet.');
      expect(result.reasoning[3]).toBe(
        'You are receiving 3000.00, which is 7000.00 less than it was worth on the books — that difference is a loss.',
      );
    });

    it('a break-even disposal says there is neither, rather than reporting a zero gain', () => {
      const result = computeDisposal(d('10000.00'), d('4000.00'), d('6000.00'));

      expect(result.reasoning[3]).toBe(
        'You are receiving exactly 6000.00, its book value, so there is neither a gain nor a loss to record.',
      );
    });
  });
});
