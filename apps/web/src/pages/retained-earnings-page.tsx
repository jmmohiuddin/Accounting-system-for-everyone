import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type { StatementOfRetainedEarningsDto } from '@nfos/shared';
import { useRetainedEarnings } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  StatementFooter,
  StatementModeBridge,
  StatementNote,
  StatementPageHeader,
  StatementTable,
  formatPeriodShort,
  formatStatementDateLong,
  presentStatementFigure,
  statementCsv,
  useStatementMode,
  type StatementRow,
} from '@/components/statements';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * The Statement of Retained Earnings (FR-153, AC-164/AC-165) — presented
 * as the BRIDGE it is: it consumes net income from the Income Statement and
 * produces the equity figure the Balance Sheet needs. That framing is the
 * requirement, not decoration, so both ends are named on the page.
 */

function StatementSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Statement of Retained Earnings">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

/** The route component: everything below renders in the reader's own mode
 * (§2.1) — the same figures, a different vocabulary (D4). */
export function RetainedEarningsPage() {
  return (
    <StatementModeBridge>
      <RetainedEarningsScreen />
    </StatementModeBridge>
  );
}

function RetainedEarningsScreen() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [comparativeStartDate, setComparativeStartDate] = useState('');
  const [comparativeEndDate, setComparativeEndDate] = useState('');

  const { data, isLoading, isError, error } = useRetainedEarnings({
    startDate,
    endDate,
    ...(comparativeStartDate ? { comparativeStartDate } : {}),
    ...(comparativeEndDate ? { comparativeEndDate } : {}),
  });

  return (
    <div className="statement-page space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to="/reports">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Reports
        </Link>
      </Button>

      {/* FR-185 — every report says what to DO with it, not what it means.
          Closed by default and hidden in print (Document 8 §14). */}
      <HowToReadThis report="retained-earnings" className="print:hidden" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="retained-earnings-start">From</Label>
          <Input
            id="retained-earnings-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="retained-earnings-end">To</Label>
          <Input
            id="retained-earnings-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="retained-earnings-comparative-start">Compare from (optional)</Label>
          <Input
            id="retained-earnings-comparative-start"
            type="date"
            value={comparativeStartDate}
            onChange={(e) => setComparativeStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="retained-earnings-comparative-end">Compare to (optional)</Label>
          <Input
            id="retained-earnings-comparative-end"
            type="date"
            value={comparativeEndDate}
            onChange={(e) => setComparativeEndDate(e.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<StatementSkeleton />}
      >
        {data ? <RetainedEarningsBody report={data} /> : null}
      </QueryBoundary>
    </div>
  );
}

function RetainedEarningsBody({ report }: { report: StatementOfRetainedEarningsDto }) {
  const { labelFor, showAccountCodes } = useStatementMode();
  const { header, bridge } = report;

  const periodLabel =
    header.periodStart && header.periodEnd
      ? formatPeriodShort(header.periodStart, header.periodEnd)
      : labelFor('AMOUNT');
  const comparativeLabel =
    header.comparativePeriodStart && header.comparativePeriodEnd
      ? formatPeriodShort(header.comparativePeriodStart, header.comparativePeriodEnd)
      : null;

  const rows = useMemo<StatementRow[]>(
    () => [
      {
        key: 'beginning',
        kind: 'line',
        label: labelFor('BEGINNING_RETAINED_EARNINGS'),
        figure: report.beginningRetainedEarnings,
        drillTo: `/reports/balance-sheet?asOf=${bridge.fromPeriodStart.slice(0, 10)}`,
      },
      {
        key: 'net-income',
        kind: 'line',
        label: labelFor('NET_INCOME'),
        note: '· from the Income Statement',
        figure: report.netIncome,
        drillTo: `/reports/income-statement`,
      },
      {
        key: 'distributions',
        kind: 'line',
        label: labelFor('DISTRIBUTIONS'),
        figure: report.distributions,
        drillTo: '/reports/trial-balance',
      },
      {
        key: 'other-movements',
        kind: 'line',
        label: labelFor('OTHER_MOVEMENTS'),
        figure: report.otherMovements,
        drillTo: '/reports/trial-balance',
      },
      {
        key: 'ending',
        kind: 'total',
        label: labelFor('ENDING_RETAINED_EARNINGS'),
        note: '· goes to the Balance Sheet',
        figure: report.endingRetainedEarnings,
        drillTo: `/reports/balance-sheet?asOf=${bridge.toAsOf.slice(0, 10)}`,
      },
    ],
    [report, bridge, labelFor],
  );

  const ownerRows = useMemo<StatementRow[]>(
    () =>
      report.owners.flatMap<StatementRow>((owner) => [
        { key: `${owner.founderId}-head`, kind: 'section', label: owner.founderName },
        {
          key: `${owner.founderId}-beginning`,
          kind: 'line',
          label: labelFor('BEGINNING_RETAINED_EARNINGS'),
          figure: owner.beginningBalance,
        },
        {
          key: `${owner.founderId}-earnings`,
          kind: 'line',
          label: 'Share of profit for the period',
          figure: owner.earningsAllocated,
        },
        {
          key: `${owner.founderId}-distributions`,
          kind: 'line',
          label: labelFor('DISTRIBUTIONS'),
          figure: owner.distributions,
        },
        {
          key: `${owner.founderId}-other`,
          kind: 'line',
          label: labelFor('OTHER_MOVEMENTS'),
          figure: owner.otherMovements,
        },
        {
          key: `${owner.founderId}-ending`,
          kind: 'subtotal',
          label: labelFor('ENDING_RETAINED_EARNINGS'),
          figure: owner.endingBalance,
        },
      ]),
    [report.owners, labelFor],
  );

  // FR-157 / FR-202. Both tables, in the order they are read: the statement
  // itself, then the per-owner breakdown, whose rows already carry an owner
  // section header each. The same rows the screen renders, so the file and
  // the screen cannot drift apart.
  function handleExport() {
    const csv = statementCsv([...rows, ...ownerRows], {
      amountLabel: periodLabel,
      comparativeLabel,
      varianceLabel: labelFor('CHANGE'),
      includeAccountCodes: showAccountCodes,
    });
    const from = (header.periodStart ?? '').slice(0, 10);
    const to = (header.periodEnd ?? '').slice(0, 10);
    downloadCsv(`retained-earnings-${from}-to-${to}.csv`, csv.headers, csv.rows);
  }

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={header}
        title={labelFor('RETAINED_EARNINGS', header.title)}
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
        caption={`${labelFor('RETAINED_EARNINGS', header.title)} for ${periodLabel}`}
        summary={
          'What was kept in the business at the start, plus the profit for the period, less ' +
          'what the owners took out, gives what is kept at the end. The double rule marks the ' +
          'closing figure, which is the one the Balance Sheet uses.'
        }
        amountLabel={periodLabel}
        comparativeLabel={comparativeLabel}
        varianceLabel={labelFor('CHANGE')}
        rows={rows}
        minWidthClassName={comparativeLabel ? 'min-w-[720px]' : 'min-w-[520px]'}
      />

      {/* F-10 with this period's own figures substituted in — the backend
          writes the sentence, so the words and the arithmetic cannot
          disagree. */}
      <StatementNote title="How this adds up">
        <p className="tabular-nums">{report.formula}</p>
        <p>
          {report.rollForwardTiesOut
            ? 'The roll-forward ties out: the closing figure is exactly the opening figure plus this period’s movements.'
            : 'The roll-forward does NOT tie out. The closing figure is not the opening figure plus this period’s movements, which means something has moved that this statement cannot see. Check the Verification Report before relying on this page.'}
        </p>
      </StatementNote>

      {/* AC-165: the bridge is only a bridge if both ends are named. */}
      <StatementNote title="How the three statements fit together">
        <p>{bridge.explanation}</p>
        <p className="tabular-nums">
          <Link to="/reports/income-statement" className="underline underline-offset-4">
            Income Statement
          </Link>{' '}
          for {formatPeriodShort(bridge.fromPeriodStart, bridge.fromPeriodEnd)} →{' '}
          {presentStatementFigure(bridge.netIncomeConsumed.display)} of profit comes in here, and{' '}
          {presentStatementFigure(bridge.retainedEarningsProduced.display)} goes out to the{' '}
          <Link
            to={`/reports/balance-sheet?asOf=${bridge.toAsOf.slice(0, 10)}`}
            className="underline underline-offset-4"
          >
            Balance Sheet
          </Link>{' '}
          at {formatStatementDateLong(bridge.toAsOf)}.
        </p>
      </StatementNote>

      {report.owners.length > 0 ? (
        <div className="statement-block space-y-2">
          <h2 className="text-lg font-semibold text-foreground">By owner</h2>
          <StatementTable
            caption="Profit kept in the business, by owner"
            summary="One block per owner: what they had at the start, their share of this period’s profit, what they took out, and what they have at the end."
            amountLabel={periodLabel}
            comparativeLabel={comparativeLabel}
            varianceLabel={labelFor('CHANGE')}
            rows={ownerRows}
            minWidthClassName={comparativeLabel ? 'min-w-[720px]' : 'min-w-[520px]'}
          />
        </div>
      ) : null}

      {/* AC-166. Rendered verbatim: both notes exist because they answer a
          question a reader has already formed by this point in the page. */}
      {report.notes.map((note, index) => (
        <StatementNote key={index}>
          <p>{note}</p>
        </StatementNote>
      ))}

      <StatementFooter header={header} />
    </div>
  );
}
