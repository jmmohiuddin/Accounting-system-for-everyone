import { describe, expect, it } from 'vitest';
import {
  AGING_BUCKETS,
  agingMatrixRows,
  bucketLabelFor,
  columnTotalsFor,
} from './aging-view-model.js';

/**
 * The seam between what the API sends and what the aging matrix renders.
 *
 * These tests are mostly about what this file must NOT do. It sits between
 * a server that has already done the arithmetic and a component that will
 * render whatever it is handed, which is exactly the position from which a
 * "small convenience" — a row total here, a zero filled in there — silently
 * becomes the client computing money.
 */
describe('AGING_BUCKETS', () => {
  /** The `id` is the API's own `AgingBucketLabel`. If it were anything
   * else, the value coming back from a cell click would need translating
   * before the detail endpoint could use it, and a lookup table in that
   * position is a thing that drifts. */
  it('uses the API bucket labels verbatim as ids, in the order the server produces them', () => {
    expect(AGING_BUCKETS.map((bucket) => bucket.id)).toEqual([
      'CURRENT',
      '1-30',
      '31-60',
      '61-90',
      '90+',
    ]);
  });

  /**
   * C-02: an overdue amount says "Overdue", it does not rely on a colour —
   * and on this report the column header is the only place that word can
   * live, because the matrix never colours a figure by sign (C-01).
   *
   * "Current" as a header would also mislead a non-accountant: it reads as
   * "the current ones" rather than "not late yet", which is the opposite
   * emphasis on a report about lateness.
   */
  it('names every late bucket "overdue" and the on-time one "not due yet"', () => {
    expect(bucketLabelFor('CURRENT')).toBe('Not due yet');
    for (const label of ['1-30', '31-60', '61-90', '90+'] as const) {
      expect(bucketLabelFor(label)).toContain('overdue');
    }
  });
});

describe('agingMatrixRows', () => {
  /** A6: the amounts are the server's exact fixed-2dp strings and they
   * cross this function untouched. Nothing is parsed to a number, so
   * nothing can be re-rounded on the way through. */
  it('passes the server amounts through as the exact strings they arrived as', () => {
    const rows = agingMatrixRows([
      {
        partyId: 'c-1',
        partyName: 'Rafiq Electronics',
        buckets: [
          { label: 'CURRENT', amount: '0.00' },
          { label: '61-90', amount: '82500.00' },
        ],
        counts: { CURRENT: 0, '1-30': 0, '31-60': 0, '61-90': 2, '90+': 0 },
        total: '82500.00',
      },
    ]);

    expect(rows[0]!.cells['61-90']).toEqual({ amount: '82500.00', count: 2 });
    expect(rows[0]!.total).toBe('82500.00');
  });

  /**
   * The row total is the server's figure, not the sum of the cells beside
   * it. This fixture is deliberately inconsistent — the buckets add to
   * 300 and the total says 999 — because a function that recomputed the
   * total would "fix" it and hide a server bug behind a client that always
   * agrees with itself.
   */
  it('never re-derives the row total from the buckets', () => {
    const rows = agingMatrixRows([
      {
        partyId: 'c-1',
        partyName: 'Rafiq Electronics',
        buckets: [
          { label: 'CURRENT', amount: '100.00' },
          { label: '1-30', amount: '200.00' },
        ],
        counts: { CURRENT: 1, '1-30': 1, '31-60': 0, '61-90': 0, '90+': 0 },
        total: '999.00',
      },
    ]);

    expect(rows[0]!.total).toBe('999.00');
  });

  /** A bucket the server did not send is absent, not zero. The matrix
   * decides how to render an absent cell; inventing `0.00` here would make
   * "the server said nothing" indistinguishable from "the server said
   * nothing is owed". */
  it('leaves a bucket the server omitted absent rather than filling in a zero', () => {
    const rows = agingMatrixRows([
      {
        partyId: 'c-1',
        partyName: 'Rafiq Electronics',
        buckets: [{ label: 'CURRENT', amount: '100.00' }],
        counts: { CURRENT: 1, '1-30': 0, '31-60': 0, '61-90': 0, '90+': 0 },
        total: '100.00',
      },
    ]);

    expect(rows[0]!.cells['90+']).toBeUndefined();
  });
});

describe('columnTotalsFor', () => {
  it('keys the footer figures by the same bucket ids the columns use', () => {
    expect(
      columnTotalsFor([
        { label: 'CURRENT', amount: '1000.00' },
        { label: '90+', amount: '250.00' },
      ]),
    ).toEqual({ CURRENT: '1000.00', '90+': '250.00' });
  });
});
