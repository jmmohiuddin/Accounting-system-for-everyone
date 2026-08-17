import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  BASIS_TREATMENTS,
  NON_CASH_EXPENSE_ROLES,
  addBacksFor,
  allocateProportionally,
  excludedSourceTypes,
  treatmentOf,
} from '../../../../src/services/report-service/basis/cash-basis-lens.js';
import type { SettlementRecognition } from '../../../../src/services/report-service/basis/types.js';

/**
 * The cash-basis lens, as arithmetic — no database, no repository.
 *
 * Two things are proved here that a live test cannot prove as sharply: that
 * the proportional split sums back to its total EXACTLY under rounding, and
 * that the treatment table covers every `sourceType` the codebase actually
 * writes. The second is a source scan rather than an assertion over a list,
 * for the same reason `test/lint/error-copy.test.ts` scans source: a list
 * maintained by hand is a list that goes stale silently, and the failure it
 * hides — a new posting path leaking accrual recognition into a cash-basis
 * report — is invisible on the report itself.
 */

const money = (value: string): Prisma.Decimal => new Prisma.Decimal(value);
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '../../../../src');

describe('the treatment table', () => {
  it('classifies the two settlement kinds TR-RPT-03 names', () => {
    expect(treatmentOf('RECEIPT')).toBe('SETTLEMENT');
    expect(treatmentOf('PAYMENT')).toBe('SETTLEMENT');
  });

  it('removes recognition that no cash backs', () => {
    for (const sourceType of ['INVOICE', 'BILL', 'CREDIT_NOTE', 'prepaid-item']) {
      expect(treatmentOf(sourceType), sourceType).toBe('RECOGNITION');
    }
  });

  it('RETAINS an entry with no provenance at all, and that default is the safe one', () => {
    // A hand-entered expense, or one from a path older than the provenance
    // columns, was recorded when the money moved — a cash basis wants it.
    // The default also fails in the safer direction: retaining something the
    // filter should have dropped overstates a figure VISIBLY, next to the
    // accrual column; dropping something it should have kept makes money
    // vanish from a report with nothing to point at.
    expect(treatmentOf(null)).toBe('RETAIN');
    expect(treatmentOf('some-engine-nobody-has-written-yet')).toBe('RETAIN');
  });

  it('excludes both removed classes from a cash-basis read', () => {
    // A settlement is excluded AND added back. Excluding it first is what
    // makes double-counting structurally impossible rather than merely
    // avoided by care.
    const excluded = excludedSourceTypes();
    expect(excluded).toContain('RECEIPT');
    expect(excluded).toContain('INVOICE');
    expect(excluded).not.toContain('close-run');
    expect(excluded).not.toContain('prior-period-adjustment');
  });

  it('names depreciation and amortization as the roles no cash ever reaches', () => {
    // TR-RPT-03's first category. Applied by ROLE, never by code (R-11), and
    // at the account rather than through the treatment table — depreciation
    // carries the same `sourceType: 'ASSET'` as an asset PURCHASE, which is
    // a real cash event.
    expect([...NON_CASH_EXPENSE_ROLES].sort()).toEqual([
      'AMORTIZATION_EXPENSE',
      'DEPRECIATION_EXPENSE',
    ]);
  });

  it('classifies every sourceType the codebase writes', () => {
    // The guard that keeps the table honest. A new posting path that stamps
    // its own provenance and never reaches this table would be RETAINED by
    // default — which is the safe direction, but silently so, and a
    // recognition retained on a cash basis is a wrong number on a report.
    const written = new Set<string>();
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, 'utf-8');
      for (const line of text.split('\n')) {
        // Comments describe source types as often as code assigns them
        // (`sourceType: 'INVOICE'` appears in three doc comments), so
        // comment lines are skipped rather than parsed.
        if (/^\s*(\*|\/\/)/.test(line)) continue;
        for (const match of line.matchAll(/\bsourceType:\s*'([^']+)'/g)) {
          written.add(match[1]!);
        }
        for (const match of line.matchAll(/\bSOURCE(?:_[A-Z]+)*(?:_TYPE)?\s*=\s*'([^']+)'/g)) {
          written.add(match[1]!);
        }
      }
    }

    expect(written.size, 'the scan found no sourceType literals at all').toBeGreaterThan(10);
    const unclassified = [...written].filter((sourceType) => !(sourceType in BASIS_TREATMENTS));
    expect(
      unclassified,
      unclassified.length === 0
        ? ''
        : `${unclassified.length} sourceType(s) are written by the codebase and have no cash-basis ` +
            `treatment, so a cash-basis report silently keeps them:\n  ${unclassified.join('\n  ')}\n` +
            'Add each to BASIS_TREATMENTS with the reason.',
    ).toEqual([]);
  });
});

describe('allocateProportionally', () => {
  it('gives the whole amount to a single weight, with nothing to round', () => {
    const shares = allocateProportionally(money('60000.00'), [
      { accountId: 'a', amount: money('100000.00') },
    ]);
    expect(shares.get('a')).toEqual(money('60000.00'));
  });

  it('splits in proportion, and the parts sum to the total EXACTLY', () => {
    // 100.00 across weights of 1, 1 and 1 is the classic case: 33.33 three
    // times is 99.99, and the missing paisa has to land somewhere
    // deliberate rather than be dropped.
    const shares = allocateProportionally(money('100.00'), [
      { accountId: 'a', amount: money('1.00') },
      { accountId: 'b', amount: money('1.00') },
      { accountId: 'c', amount: money('1.00') },
    ]);
    const total = [...shares.values()].reduce((sum, share) => sum.plus(share), money('0'));
    expect(total).toEqual(money('100.00'));
    expect([...shares.values()].map((share) => share.toFixed(2)).sort()).toEqual([
      '33.33',
      '33.33',
      '33.34',
    ]);
  });

  it('places the residual on the LARGEST weight, not on the first', () => {
    // Placing it on the first would make a financial figure depend on the
    // order rows came back from the database, which is not a property a
    // financial figure may have. The largest weight also absorbs it with the
    // smallest distortion of itself.
    const weights = [
      { accountId: 'small', amount: money('1.00') },
      { accountId: 'large', amount: money('2.00') },
    ];
    const forward = allocateProportionally(money('10.00'), weights);
    const reversed = allocateProportionally(money('10.00'), [...weights].reverse());

    expect(forward.get('small')).toEqual(money('3.33'));
    expect(forward.get('large')).toEqual(money('6.67'));
    // The same answer whichever order the weights arrive in.
    expect(reversed.get('small')).toEqual(forward.get('small'));
    expect(reversed.get('large')).toEqual(forward.get('large'));
  });

  it('allocates nothing when there is nothing to allocate', () => {
    expect(
      allocateProportionally(money('0.00'), [{ accountId: 'a', amount: money('5') }]).size,
    ).toBe(0);
    expect(allocateProportionally(money('10.00'), []).size).toBe(0);
    // Weights that sum to zero cannot express a proportion at all — dividing
    // by them would produce Infinity, and guessing an even split would be
    // inventing an answer.
    expect(
      allocateProportionally(money('10.00'), [{ accountId: 'a', amount: money('0') }]).size,
    ).toBe(0);
  });
});

describe('addBacksFor', () => {
  const settlement = (overrides: Partial<SettlementRecognition> = {}): SettlementRecognition => ({
    kind: 'RECEIPT',
    settlementEntryId: 'entry-1',
    sourceType: 'RECEIPT',
    entryDate: new Date('2026-09-15T00:00:00.000Z'),
    cashAmount: money('60000.00'),
    recognitionWeights: [{ accountId: 'revenue-1', amount: money('100000.00') }],
    ...overrides,
  });

  it('posts a receipt against the revenue account its invoice recognised', () => {
    const result = addBacksFor([settlement()]);
    expect(result.byAccountId.get('revenue-1')).toEqual(money('60000.00'));
    expect(result.revenueAddedBack).toEqual(money('60000.00'));
    expect(result.expenseAddedBack).toEqual(money('0'));
    expect(result.unattributed).toEqual(money('0'));
  });

  it('splits one receipt across an invoice that recognised two revenue accounts', () => {
    const result = addBacksFor([
      settlement({
        cashAmount: money('50000.00'),
        recognitionWeights: [
          { accountId: 'revenue-1', amount: money('75000.00') },
          { accountId: 'revenue-2', amount: money('25000.00') },
        ],
      }),
    ]);
    expect(result.byAccountId.get('revenue-1')).toEqual(money('37500.00'));
    expect(result.byAccountId.get('revenue-2')).toEqual(money('12500.00'));
    expect(result.revenueAddedBack).toEqual(money('50000.00'));
  });

  it('reports money it cannot attribute rather than dropping it', () => {
    // A receipt against an invoice that never reached the ledger. Silently
    // losing it would make cash-basis income understate by an amount nothing
    // on the page explains — so it is reported, and INV-18 goes looking for
    // the cause.
    const result = addBacksFor([settlement({ recognitionWeights: [] })]);
    expect(result.byAccountId.size).toBe(0);
    expect(result.unattributed).toEqual(money('60000.00'));
    // NOT counted as revenue added back: it reached no revenue account, and
    // claiming otherwise would break the reconciliation identity.
    expect(result.revenueAddedBack).toEqual(money('0'));
  });

  it('SKIPS a settlement the filter kept — the old cash-basis receipt case', () => {
    // A receipt posted before the accrual conversion carried no provenance
    // stamp and credited a revenue account directly, so the filter RETAINS
    // it and its revenue is already in the period's figure. Adding the
    // amount back would report the same money twice. This is the guard that
    // makes double-counting impossible rather than merely unlikely.
    const result = addBacksFor([settlement({ sourceType: null })]);
    expect(result.byAccountId.size).toBe(0);
    expect(result.revenueAddedBack).toEqual(money('0'));
    expect(result.unattributed).toEqual(money('0'));
  });

  it('accumulates several settlements against the same account', () => {
    const result = addBacksFor([
      settlement({ cashAmount: money('10000.00') }),
      settlement({ settlementEntryId: 'entry-2', cashAmount: money('25000.00') }),
      settlement({
        kind: 'PAYMENT',
        sourceType: 'PAYMENT',
        settlementEntryId: 'entry-3',
        cashAmount: money('30000.00'),
        recognitionWeights: [{ accountId: 'expense-1', amount: money('50000.00') }],
      }),
    ]);
    expect(result.byAccountId.get('revenue-1')).toEqual(money('35000.00'));
    expect(result.byAccountId.get('expense-1')).toEqual(money('30000.00'));
    expect(result.revenueAddedBack).toEqual(money('35000.00'));
    expect(result.expenseAddedBack).toEqual(money('30000.00'));
  });
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    if (statSync(full).isDirectory()) files.push(...sourceFiles(full));
    else if (entry.endsWith('.ts')) files.push(full);
  }
  return files;
}
