import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { PartyStatementView } from '@/components/due-tracking/party-statement-view.js';
import { StatementPeriodFields } from '@/components/due-tracking/statement-period-fields.js';
import { useVendorStatement } from '@/query/hooks/use-party-statements.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';
import {
  formatPeriodLong,
  formatStatementTimestamp,
} from '@/components/statements/statement-format.js';

/**
 * Statement of account for one supplier — FR-84.
 *
 * The same document from the other side: what a supplier billed, what was
 * paid them, and what is left. Its most common use is checking it against
 * the statement the supplier themselves sent, which is why the reference
 * column matters as much as the figures — a line that cannot be matched to
 * the supplier's own paperwork is a line that will be argued about.
 *
 * Same A6 position as the customer statement: every figure, including the
 * running balance, is the server's. **`GET /vendors/:id/statement` does not
 * exist yet.**
 */
export function VendorStatementPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const from = searchParams.get('from') ?? firstOfCurrentMonthIso();
  const to = searchParams.get('to') ?? todayIso();

  const statement = useVendorStatement(id, { from, to });

  return (
    <div className="mx-auto max-w-[1180px] space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to={id ? `/vendors/${id}` : '/vendors'}>
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to vendor
        </Link>
      </Button>

      <div className="hidden border-b border-black pb-3 print:block">
        <BrandLogo variant="full" className="h-8 w-auto" />
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">Statement of account</h1>
          <p className="text-sm text-muted-foreground">
            {statement.data?.vendor.name ?? 'Loading…'}
          </p>
          {/* A date field mid-edit is momentarily empty, and a half-typed
              period is not a period — the sentence waits rather than
              printing "Invalid Date" at the reader. */}
          <p className="text-sm text-muted-foreground">
            {from && to
              ? formatPeriodLong(`${from}T00:00:00.000Z`, `${to}T00:00:00.000Z`)
              : 'Pick the dates this statement should cover.'}
          </p>
        </header>
        <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}>
          <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Print
        </Button>
      </div>

      <StatementPeriodFields
        idPrefix="vendor-statement"
        from={from}
        to={to}
        onChange={(period) => setSearchParams(period, { replace: true })}
      />

      <QueryBoundary
        isLoading={statement.isLoading}
        isError={statement.isError}
        error={statement.error}
        loadingFallback={
          <div className="space-y-3" role="status" aria-label="Loading this statement">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        }
      >
        {statement.data && (
          <PartyStatementView
            caption={`Everything ${statement.data.vendor.name} billed and everything they were paid, in the order it happened.`}
            chargeLabel="Billed"
            paymentLabel="Paid"
            openingLabel="Owed at the start"
            closingLabel="Still owed"
            lines={statement.data.lines}
            openingBalance={statement.data.openingBalance}
            closingBalance={statement.data.closingBalance}
            totalCharges={statement.data.totalCharges}
            totalPayments={statement.data.totalPayments}
            aging={statement.data.aging}
          />
        )}
      </QueryBoundary>

      {statement.data && (
        <footer className="space-y-0.5 text-xs text-muted-foreground">
          <p>Generated {formatStatementTimestamp(statement.data.generatedAt)}.</p>
          <p>Confidential.</p>
        </footer>
      )}
    </div>
  );
}
