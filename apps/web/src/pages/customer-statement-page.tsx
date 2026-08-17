import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { PartyStatementView } from '@/components/due-tracking/party-statement-view.js';
import { StatementPeriodFields } from '@/components/due-tracking/statement-period-fields.js';
import { useCustomerStatement } from '@/query/hooks/use-party-statements.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';
import {
  formatPeriodLong,
  formatStatementTimestamp,
} from '@/components/statements/statement-format.js';

/**
 * Statement of account for one customer — FR-76.
 *
 * ── What a statement of account is, and is not ──────────────────────────
 *
 * It is not a financial statement. It is one customer's side of the
 * receivables ledger written out in the order things happened: what they
 * were charged, what they paid, what a credit note took off, and what was
 * left after each of those. It exists because "you owe ৳ 82,500" is not an
 * argument and "here is every invoice and every payment since March, and
 * this is what is left" is.
 *
 * ── A6 ──────────────────────────────────────────────────────────────────
 *
 * Every figure on it — the opening balance, each running balance, both
 * totals, the closing balance and its aging — is computed by the server and
 * rendered here unchanged. **`GET /clients/:id/statement` does not exist
 * yet**; until it does this page renders its error state. Deriving the
 * running balance in the browser from the invoice and receipt lists that DO
 * exist was the alternative, and it would put a second, untested
 * implementation of the customer's balance in front of the customer.
 *
 * ── Print (P-01) ────────────────────────────────────────────────────────
 *
 * This is a document people email and post. It prints from this template
 * behind a media query — the controls and the navigation drop away, the
 * mark and the period line appear, the table is untouched. There is no
 * second print component, because a second component is a second design
 * and the two diverge the first time either is edited.
 */
export function CustomerStatementPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const from = searchParams.get('from') ?? firstOfCurrentMonthIso();
  const to = searchParams.get('to') ?? todayIso();

  const statement = useCustomerStatement(id, { from, to });

  return (
    <div className="mx-auto max-w-[1180px] space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to={id ? `/clients/${id}` : '/clients'}>
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to client
        </Link>
      </Button>

      {/* P-02: light mark, business name, document title, period. */}
      <div className="hidden border-b border-black pb-3 print:block">
        <BrandLogo variant="full" className="h-8 w-auto" />
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">Statement of account</h1>
          <p className="text-sm text-muted-foreground">
            {statement.data?.client.name ?? 'Loading…'}
          </p>
          {/* §7.3: long-form dates in prose, never relative time. A date
              field mid-edit is momentarily empty, and a half-typed period
              is not a period — the sentence waits rather than printing
              "Invalid Date" at the reader. */}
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
        idPrefix="customer-statement"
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
            caption={`Everything ${statement.data.client.name} was charged and everything they paid, in the order it happened.`}
            chargeLabel="Charged"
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
        // P-03: generation timestamp with its timezone, and the
        // confidentiality line — this document leaves the building.
        <footer className="space-y-0.5 text-xs text-muted-foreground">
          <p>Generated {formatStatementTimestamp(statement.data.generatedAt)}.</p>
          <p>Confidential — intended only for {statement.data.client.name}.</p>
        </footer>
      )}
    </div>
  );
}
