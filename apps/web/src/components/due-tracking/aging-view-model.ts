import type { AgingBucketDto, AgingBucketLabel } from '@nfos/shared';
import type { AgingBucket, AgingRow } from '@/components/ui/aging-matrix.js';
import type { AgingReportRowDto } from '@/api/endpoints/aging.js';

/**
 * The translation between what the API sends and what `AgingMatrix` renders
 * — shared by the AR and AP aging pages, because a supplier's 61-90 bucket
 * and a customer's are the same range of days and must not be spelled two
 * different ways on two screens.
 *
 * ── This file performs no arithmetic ────────────────────────────────────
 *
 * Every function below is a relabelling or a reshaping. Nothing adds a
 * bucket to another bucket, nothing totals a row, nothing decides which
 * bucket a document falls in. Principle A6: the client formats, it never
 * calculates. If a figure is missing from the payload it becomes `null` —
 * "not meaningful" on screen (N-07/FR-164) — and never a zero we invented.
 */

/**
 * The five buckets, in the order `due-calculation.ts` produces them, with
 * the wording a reader parses without a legend.
 *
 * "Current" is the standard accounting label and it is actively misleading
 * to a non-accountant: it reads as "these are the current ones" rather than
 * "these are not late yet", which is the opposite emphasis on a report
 * about lateness. C-02 also requires an overdue figure to *say* overdue
 * rather than rely on a colour, and here the column header is the only
 * place that word can live — the matrix itself never colours a figure by
 * sign (C-01).
 *
 * The `id` is the API's own `AgingBucketLabel`, so the value that comes back
 * from a cell click is the value the detail endpoint expects, with no
 * lookup table in between that could drift.
 */
export const AGING_BUCKETS: AgingBucket[] = [
  { id: 'CURRENT', label: 'Not due yet' },
  { id: '1-30', label: '1–30 days overdue' },
  { id: '31-60', label: '31–60 days overdue' },
  { id: '61-90', label: '61–90 days overdue' },
  { id: '90+', label: 'Over 90 days overdue' },
];

const BUCKET_LABELS = new Map(AGING_BUCKETS.map((bucket) => [bucket.id, bucket.label]));

/** The human label for one bucket — used in the drill-down heading, which
 * must name the same range the column header named. */
export function bucketLabelFor(label: AgingBucketLabel): string {
  return BUCKET_LABELS.get(label) ?? label;
}

/** API rows → matrix rows. Amounts pass through as the exact strings the
 * server sent; only the shape changes. */
export function agingMatrixRows(rows: AgingReportRowDto[]): AgingRow[] {
  return rows.map((row) => ({
    partyId: row.partyId,
    partyName: row.partyName,
    cells: Object.fromEntries(
      row.buckets.map((bucket) => [
        bucket.label,
        { amount: bucket.amount, count: row.counts?.[bucket.label] },
      ]),
    ),
    total: row.total,
  }));
}

/** The footer row's figures, keyed by bucket id. */
export function columnTotalsFor(buckets: AgingBucketDto[]): Record<string, string | null> {
  return Object.fromEntries(buckets.map((bucket) => [bucket.label, bucket.amount]));
}
