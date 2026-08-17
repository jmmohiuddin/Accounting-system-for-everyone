import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AgingBucketLabel } from '@nfos/shared';
import { QueryBoundary } from '@/components/query-boundary.js';
import { AgingMatrix } from '@/components/ui/aging-matrix.js';
import { AsOfDateField } from '@/components/due-tracking/as-of-date-field.js';
import { AgingDrillDown } from '@/components/due-tracking/aging-drill-down.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { useApAging, useApAgingDetail } from '@/query/hooks/use-aging.js';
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
 * AP aging — FR-83. "Money you owe, by how late it is."
 *
 * The mirror of `ar-aging-page.tsx` and deliberately not a shared component
 * parameterised by register: the two reports answer opposite questions and
 * their copy differs on every line that matters. What IS shared is the part
 * that must never diverge — the five buckets and their wording
 * (`aging-view-model.ts`) and the drill-down table — so a supplier's
 * "61–90 days overdue" and a customer's are the same range, spelled the
 * same way.
 *
 * Same A6 position as AR: every figure arrives computed. The bucket
 * arithmetic lives in `due-calculation.ts`, is tested there, and is not
 * repeated here. **`GET /reports/ap-aging` does not exist yet** — until it
 * does this page renders its error state rather than an invented answer.
 */
export function ApAgingPage() {
  const { mode } = useTerm();
  const [searchParams, setSearchParams] = useSearchParams();
  const asOf = searchParams.get('asOf') ?? todayIso();
  const [selection, setSelection] = useState<{
    partyId: string;
    bucket: AgingBucketLabel;
  } | null>(null);

  const aging = useApAging(asOf);
  const detail = useApAgingDetail(asOf, selection);

  const row = aging.data?.rows.find((candidate) => candidate.partyId === selection?.partyId);
  const cell = row?.buckets.find((bucket) => bucket.label === selection?.bucket);

  const title = mode === 'SIMPLE' ? 'Money you owe, by how late it is' : 'Accounts payable aging';

  return (
    <div className="mx-auto max-w-[1180px] space-y-6 p-6 print:p-0">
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
        id="ap-aging-as-of"
        value={asOf}
        onChange={(next) => {
          setSelection(null);
          setSearchParams(next ? { asOf: next } : {}, { replace: true });
        }}
        hint="Change this to see how late what you owed was on an earlier date."
      />

      <QueryBoundary isLoading={aging.isLoading} isError={aging.isError} error={aging.error}>
        {aging.data && (
          <AgingMatrix
            caption="Money you owe, by how late it is."
            summary="One row per supplier. Each column is a range of days past the due date, and every figure opens the bills behind it."
            partyLabel="Supplier"
            buckets={AGING_BUCKETS}
            rows={agingMatrixRows(aging.data.rows)}
            columnTotals={columnTotalsFor(aging.data.columnTotals)}
            grandTotal={aging.data.grandTotal}
            onCellSelect={({ partyId, bucketId }) =>
              setSelection({ partyId, bucket: bucketId as AgingBucketLabel })
            }
            emptyTitle="You don't owe anyone anything"
            emptyDescription="Once a bill is unpaid, it will appear here grouped by how late it is."
          />
        )}
      </QueryBoundary>

      {selection && row && (
        <AgingDrillDown
          partyName={row.partyName}
          bucketLabel={bucketLabelFor(selection.bucket)}
          cellTotal={cell?.amount ?? '0.00'}
          documentLabel="Bill"
          documents={detail.data?.map((bill) => ({
            id: bill.id,
            reference: bill.billNumber,
            dueDate: bill.dueDate,
            totalAmount: bill.totalAmount,
            outstandingAmount: bill.outstandingAmount,
            status: bill.status,
            overdue: bill.overdue,
            href: `/bills/${bill.id}`,
          }))}
          isLoading={detail.isLoading}
          isError={detail.isError}
          error={detail.error}
          onClose={() => setSelection(null)}
        />
      )}

      {aging.data && (
        <footer className="text-xs text-muted-foreground">
          Generated {formatStatementTimestamp(aging.data.generatedAt)}.
        </footer>
      )}
    </div>
  );
}
