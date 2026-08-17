import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AgingBucketLabel } from '@nfos/shared';
import { QueryBoundary } from '@/components/query-boundary.js';
import { AgingMatrix } from '@/components/ui/aging-matrix.js';
import { AsOfDateField } from '@/components/due-tracking/as-of-date-field.js';
import { AgingDrillDown } from '@/components/due-tracking/aging-drill-down.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { useArAging, useArAgingDetail } from '@/query/hooks/use-aging.js';
import { useTerm } from '@/mode';
import { todayIso } from '@/lib/current-month.js';
import {
  AGING_BUCKETS,
  agingMatrixRows,
  bucketLabelFor,
  columnTotalsFor,
} from '@/components/due-tracking/aging-view-model.js';
import {
  formatStatementDateLong,
  formatStatementTimestamp,
} from '@/components/statements/statement-format.js';

/**
 * AR aging — FR-75. "Money owed to you, by how late it is."
 *
 * ── What this page does and does not do ─────────────────────────────────
 *
 * It renders. Every figure on it — each bucket, each row total, each column
 * total, the grand total — arrives from `GET /reports/ar-aging` already
 * computed, and nothing here adds, subtracts, or decides which bucket an
 * invoice belongs in (principle A6). The bucket arithmetic already exists
 * and is tested, in `apps/api/src/services/due-tracking/due-calculation.ts`;
 * re-deriving it in the browser would produce a second implementation that
 * could disagree with the first, on a report whose entire value is being
 * trusted.
 *
 * **That endpoint does not exist yet.** Until it does this page renders its
 * error state, which is the honest answer to "how late is everything?" when
 * the server cannot say. See `src/api/endpoints/aging.ts` for the contract
 * it is written against.
 *
 * ── The as-of date is the report ────────────────────────────────────────
 *
 * It lives in the URL, so a founder can send someone "the aging at
 * 30 September" rather than "the aging, if you set the date". It defaults
 * to today, it is stated in the header in words, and it is echoed back by
 * the server so the figures and the date can never come from different
 * questions.
 */
export function ArAgingPage() {
  const { mode } = useTerm();
  const [searchParams, setSearchParams] = useSearchParams();
  const asOf = searchParams.get('asOf') ?? todayIso();
  const [selection, setSelection] = useState<{
    partyId: string;
    bucket: AgingBucketLabel;
  } | null>(null);

  const aging = useArAging(asOf);
  const detail = useArAgingDetail(asOf, selection);

  const row = aging.data?.rows.find((candidate) => candidate.partyId === selection?.partyId);
  const cell = row?.buckets.find((bucket) => bucket.label === selection?.bucket);

  // §13.3: the sentence the reader needs, not a paraphrase assembled out of
  // the dictionary. Both modes name the same report over the same figures.
  const title =
    mode === 'SIMPLE' ? 'Money owed to you, by how late it is' : 'Accounts receivable aging';

  return (
    <div className="mx-auto max-w-[1180px] space-y-6 p-6 print:p-0">
      {/* P-02: the light mark, the report title and the as-at date, on
          paper. On screen the App Shell already carries the mark. */}
      <div className="hidden border-b border-black pb-3 print:block">
        <BrandLogo variant="full" className="h-8 w-auto" />
      </div>

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
        <p className="text-sm text-muted-foreground">
          As at {formatStatementDateLong(aging.data?.asOf ?? `${asOf}T00:00:00.000Z`)}
        </p>
      </header>

      <AsOfDateField
        id="ar-aging-as-of"
        value={asOf}
        onChange={(next) => {
          // A new date is a new question, so an open breakdown from the old
          // one is closed rather than left showing figures measured from a
          // date the reader has moved off.
          setSelection(null);
          setSearchParams(next ? { asOf: next } : {}, { replace: true });
        }}
        hint="Change this to see how late what you were owed was on an earlier date."
      />

      <QueryBoundary isLoading={aging.isLoading} isError={aging.isError} error={aging.error}>
        {aging.data && (
          <AgingMatrix
            caption="Money owed to you, by how late it is."
            summary="One row per customer. Each column is a range of days past the due date, and every figure opens the invoices behind it."
            partyLabel="Customer"
            buckets={AGING_BUCKETS}
            rows={agingMatrixRows(aging.data.rows)}
            columnTotals={columnTotalsFor(aging.data.columnTotals)}
            grandTotal={aging.data.grandTotal}
            onCellSelect={({ partyId, bucketId }) =>
              setSelection({ partyId, bucket: bucketId as AgingBucketLabel })
            }
            emptyTitle="Nobody owes you anything"
            emptyDescription="Once an invoice is unpaid, it will appear here grouped by how late it is."
          />
        )}
      </QueryBoundary>

      {selection && row && (
        <AgingDrillDown
          partyName={row.partyName}
          bucketLabel={bucketLabelFor(selection.bucket)}
          cellTotal={cell?.amount ?? '0.00'}
          documentLabel="Invoice"
          documents={detail.data?.map((invoice) => ({
            id: invoice.id,
            reference: invoice.invoiceNumber,
            dueDate: invoice.dueDate,
            totalAmount: invoice.totalAmount,
            outstandingAmount: invoice.outstandingAmount,
            status: invoice.status,
            overdue: invoice.overdue,
            href: `/invoices/${invoice.id}`,
          }))}
          isLoading={detail.isLoading}
          isError={detail.isError}
          error={detail.error}
          onClose={() => setSelection(null)}
        />
      )}

      {/* P-03: when this was generated, with its timezone. A statement
          without one is a claim about a moment nobody can identify. */}
      {aging.data && (
        <footer className="text-xs text-muted-foreground">
          Generated {formatStatementTimestamp(aging.data.generatedAt)}.
        </footer>
      )}
    </div>
  );
}
