import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type { BalanceSheetDto, BalanceSheetSectionDto } from '@nfos/shared';
import { useBalanceSheet } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  StatementAssertion,
  StatementFooter,
  StatementModeBridge,
  StatementNote,
  StatementPageHeader,
  StatementTable,
  StatementTieOut,
  formatStatementDate,
  presentStatementFigure,
  statementCsv,
  useStatementMode,
  type StatementRow,
} from '@/components/statements';
import { downloadCsv } from '@/lib/csv-export.js';
import { todayIso } from '@/lib/current-month.js';

/**
 * The Balance Sheet (FR-150). Read-only: every figure on this page is the
 * Report Service's `display` string, and the only thing React decides is
 * where it sits. The as-at and comparative date inputs choose WHICH report
 * to ask the backend for; they never change one.
 */

function StatementSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Balance Sheet">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-[28rem] w-full" />
    </div>
  );
}

/** Drill-through for a subtotal or a total (D3 / FR-158): the accounts
 * behind it, at the same date. Every number is traceable, including the
 * ones the reader did not have to add up themselves. */
function totalsDrillTo(asOf: string): string {
  return `/reports/trial-balance?asOf=${asOf}`;
}

function sectionRows(
  section: BalanceSheetSectionDto,
  sectionKey: string,
  sectionLabel: string,
  totalLabel: string,
  asOf: string,
): StatementRow[] {
  const rows: StatementRow[] = [
    { key: `${sectionKey}-head`, kind: 'section', label: sectionLabel },
  ];

  for (const [index, line] of section.lines.entries()) {
    const drillTo = line.accountCode ? `/chart-of-accounts/${line.accountCode}` : null;

    if (line.contraLines.length > 0) {
      // T-06's exact case: cost, then what has been written off against it
      // indented beneath, then the net. Keeping the two apart preserves
      // information a single net figure destroys (AC-118/AC-119).
      rows.push({
        key: `${sectionKey}-${index}-gross`,
        kind: 'line',
        label: `${line.accountName}, at cost`,
        accountCode: line.accountCode,
        figure: line.grossFigure,
        drillTo,
      });
      for (const contra of line.contraLines) {
        rows.push({
          key: `${sectionKey}-${index}-contra-${contra.accountCode}`,
          kind: 'line',
          label: contra.accountName,
          accountCode: contra.accountCode,
          indent: true,
          figure: contra.figure,
          drillTo: `/chart-of-accounts/${contra.accountCode}`,
        });
      }
      rows.push({
        key: `${sectionKey}-${index}-net`,
        kind: 'subtotal',
        label: `${line.accountName}, net`,
        figure: line.figure,
        drillTo,
      });
      continue;
    }

    rows.push({
      key: `${sectionKey}-${index}`,
      kind: 'line',
      label: line.accountName,
      accountCode: line.accountCode,
      figure: line.figure,
      drillTo,
    });
  }

  rows.push({
    key: `${sectionKey}-total`,
    kind: 'subtotal',
    label: totalLabel,
    figure: section.total,
    drillTo: totalsDrillTo(asOf),
  });

  return rows;
}

/** The route component: everything below renders in the reader's own mode
 * (§2.1) — the same figures, a different vocabulary (D4). */
export function BalanceSheetPage() {
  return (
    <StatementModeBridge>
      <BalanceSheetScreen />
    </StatementModeBridge>
  );
}

function BalanceSheetScreen() {
  // A drill-through from another statement arrives with the date it was
  // looking at — the reader lands on the same moment they came from.
  const [searchParams] = useSearchParams();
  const [asOf, setAsOf] = useState(searchParams.get('asOf') ?? todayIso());
  const [comparativeAsOf, setComparativeAsOf] = useState('');
  const { labelFor } = useStatementMode();

  const { data, isLoading, isError, error } = useBalanceSheet({
    asOf,
    ...(comparativeAsOf ? { comparativeAsOf } : {}),
  });

  const rows = useMemo<StatementRow[]>(() => {
    if (!data) return [];
    const drill = totalsDrillTo(asOf);
    return [
      ...sectionRows(
        data.currentAssets,
        'current-assets',
        labelFor('CURRENT_ASSETS', data.currentAssets.title),
        `Total ${labelFor('CURRENT_ASSETS', data.currentAssets.title).toLowerCase()}`,
        asOf,
      ),
      ...sectionRows(
        data.nonCurrentAssets,
        'non-current-assets',
        labelFor('NON_CURRENT_ASSETS', data.nonCurrentAssets.title),
        `Total ${labelFor('NON_CURRENT_ASSETS', data.nonCurrentAssets.title).toLowerCase()}`,
        asOf,
      ),
      {
        key: 'total-assets',
        kind: 'total',
        label: labelFor('TOTAL_ASSETS'),
        figure: data.totalAssets,
        drillTo: drill,
      },
      ...sectionRows(
        data.currentLiabilities,
        'current-liabilities',
        labelFor('CURRENT_LIABILITIES', data.currentLiabilities.title),
        `Total ${labelFor('CURRENT_LIABILITIES', data.currentLiabilities.title).toLowerCase()}`,
        asOf,
      ),
      ...sectionRows(
        data.longTermLiabilities,
        'long-term-liabilities',
        labelFor('LONG_TERM_LIABILITIES', data.longTermLiabilities.title),
        `Total ${labelFor('LONG_TERM_LIABILITIES', data.longTermLiabilities.title).toLowerCase()}`,
        asOf,
      ),
      {
        key: 'total-liabilities',
        kind: 'subtotal',
        label: labelFor('TOTAL_LIABILITIES'),
        figure: data.totalLiabilities,
        drillTo: drill,
      },
      ...sectionRows(
        data.equity,
        'equity',
        labelFor('EQUITY', data.equity.title),
        labelFor('TOTAL_EQUITY'),
        asOf,
      ),
      {
        key: 'total-liabilities-and-equity',
        kind: 'total',
        label: labelFor('TOTAL_LIABILITIES_AND_EQUITY'),
        figure: data.totalLiabilitiesAndEquity,
        drillTo: drill,
      },
    ];
  }, [data, asOf, labelFor]);

  return (
    <div className="statement-page space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to="/reports">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Reports
        </Link>
      </Button>

      {/* FR-185 — every report says what to DO with it, not what it means.
          Closed by default and hidden in print (Document 8 §14). The three
          primary statements were the only reports without it, which is
          backwards: they are the ones a reader is least sure how to act on. */}
      <HowToReadThis report="balance-sheet" className="print:hidden" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="balance-sheet-as-of">As at</Label>
          <Input
            id="balance-sheet-as-of"
            type="date"
            value={asOf}
            onChange={(e) => setAsOf(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="balance-sheet-comparative">Compare with (optional)</Label>
          <Input
            id="balance-sheet-comparative"
            type="date"
            value={comparativeAsOf}
            onChange={(e) => setComparativeAsOf(e.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<StatementSkeleton />}
      >
        {data ? <BalanceSheetBody report={data} rows={rows} asOf={asOf} /> : null}
      </QueryBoundary>
    </div>
  );
}

function BalanceSheetBody({
  report,
  rows,
  asOf,
}: {
  report: BalanceSheetDto;
  rows: StatementRow[];
  asOf: string;
}) {
  const { labelFor, showAccountCodes } = useStatementMode();
  const hasComparative = report.header.comparativeAsOf !== null;
  // The header's own as-at date, not the input's — the report states the
  // date it was actually produced for.
  const asOfLabel = formatStatementDate(report.header.asOf ?? asOf);
  const comparativeLabel = report.header.comparativeAsOf
    ? formatStatementDate(report.header.comparativeAsOf)
    : null;

  // FR-157 / FR-202: the same rows the table renders, so the file and the
  // screen cannot drift apart. No figure is recomputed here.
  function handleExport() {
    const csv = statementCsv(rows, {
      amountLabel: asOfLabel,
      comparativeLabel,
      varianceLabel: labelFor('CHANGE'),
      includeAccountCodes: showAccountCodes,
    });
    downloadCsv(
      `balance-sheet-${(report.header.asOf ?? asOf).slice(0, 10)}.csv`,
      csv.headers,
      csv.rows,
    );
  }

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={report.header}
        title={labelFor('BALANCE_SHEET', report.header.title)}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Print
            </Button>
          </>
        }
      />

      <StatementTable
        caption={`${labelFor('BALANCE_SHEET', report.header.title)} as at ${asOfLabel}`}
        summary={
          'Grouped into what you own, what you owe and what is left. Indented lines are a ' +
          'component of the line above them. A rule above a figure marks a subtotal; a double ' +
          'rule beneath one marks a final total. Every figure links to the entries behind it.'
        }
        rowHeaderLabel=""
        amountLabel={asOfLabel}
        comparativeLabel={comparativeLabel}
        varianceLabel={labelFor('CHANGE')}
        rows={rows}
        minWidthClassName={hasComparative ? 'min-w-[720px]' : 'min-w-[520px]'}
      />

      {/* §7.2: the cross-statement assertion, in words. The Balance Sheet's
          footer asserts the accounting equation explicitly rather than
          leaving the reader to add two totals and hope. */}
      <StatementAssertion
        heading={report.equation.label}
        left={{ label: labelFor('TOTAL_ASSETS'), display: report.totalAssets.display }}
        right={[
          { label: labelFor('TOTAL_LIABILITIES'), display: report.totalLiabilities.display },
          { label: labelFor('TOTAL_EQUITY'), display: report.totalEquity.display },
        ]}
        verdict={report.equation.verdict}
        agrees={report.equation.agrees}
      />

      <StatementTieOut tieOut={report.cashTieOut} />

      {/* FR-151 / AC-154. The note is always present: when the register
          could not split the loan the note says so in words, because an
          unsplit loan looks exactly like a loan with nothing due within
          twelve months. */}
      <StatementNote title="Loans">
        <p>{report.loans.note}</p>
        {report.loans.available ? (
          <p className="tabular-nums">
            Due within a year {presentStatementFigure(report.loans.currentPortion.display)} · due
            later {presentStatementFigure(report.loans.longTermPortion.display)} · total{' '}
            {presentStatementFigure(report.loans.total.display)}.
          </p>
        ) : null}
      </StatementNote>

      <StatementNote title={labelFor('RETAINED_EARNINGS_LINE')}>
        <p className="tabular-nums">
          {presentStatementFigure(report.retainedEarningsBlock.display)} of the owners&rsquo; share
          above is profit kept in the business.{' '}
          <Link
            to={`/reports/retained-earnings?endDate=${asOf}`}
            className="underline underline-offset-4"
          >
            See how it got there
          </Link>
          .
        </p>
      </StatementNote>

      <StatementFooter header={report.header} />
    </div>
  );
}
