import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  deferredRevenueExplanation,
  prepaidReleaseExplanation,
} from '../../../src/services/adjustment-service/explanations.js';

/**
 * FR-135's sentence, tested as the deliverable it is. The wording is
 * asserted in full rather than by keyword, because the whole value of this
 * field is that a non-accountant can read it and decide — a regression
 * that quietly turned it into "Debit 6100, credit 1300" would pass every
 * keyword check and fail the requirement completely.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

const utc = (dateOnly: string) => new Date(`${dateOnly}T00:00:00.000Z`);

describe('adjustment explanations (FR-135)', () => {
  it('names the misstatement a missing prepaid release would leave behind', () => {
    const sentence = prepaidReleaseExplanation({
      amount: d('10000.00'),
      periodStart: utc('2026-02-01'),
      periodEnd: utc('2026-02-28'),
      prepaidAccountName: 'Prepayments',
      expenseAccountName: 'Facilities',
    });

    expect(sentence).toBe(
      'Without this entry the balance sheet still shows 10000.00 sitting in Prepayments as ' +
        'something the business has yet to receive, even though 2026-02-01 to 2026-02-28 has ' +
        'already been used up — so assets are overstated by 10000.00 and profit is overstated ' +
        'by the same amount, because Facilities is missing a cost this period genuinely ' +
        'incurred.',
    );
  });

  it('names the misstatement a missing revenue recognition would leave behind', () => {
    const sentence = deferredRevenueExplanation({
      amount: d('10000.00'),
      periodStart: utc('2026-02-01'),
      periodEnd: utc('2026-02-28'),
      deferredAccountName: 'Deferred Revenue',
      revenueAccountName: 'Retainer / Subscription Revenue',
    });

    expect(sentence).toBe(
      'Without this entry the balance sheet still shows 10000.00 in Deferred Revenue as money ' +
        'the business owes the customer, even though 2026-02-01 to 2026-02-28 has already been ' +
        'delivered — so liabilities are overstated by 10000.00 and both Retainer / ' +
        'Subscription Revenue and profit are understated by the same amount.',
    );
  });

  it('writes money with exactly two decimal places, never a bare number', () => {
    const sentence = prepaidReleaseExplanation({
      amount: d('333.3'),
      periodStart: utc('2026-01-01'),
      periodEnd: utc('2026-01-31'),
      prepaidAccountName: 'Prepayments',
      expenseAccountName: 'Facilities',
    });

    expect(sentence).toContain('333.30');
    expect(sentence).not.toContain('333.3 ');
  });
});
