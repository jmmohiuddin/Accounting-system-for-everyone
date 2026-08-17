import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type {
  CashFlowSectionDto,
  CashFlowStatementDto,
  DirectCashFlowDto,
  IndirectCashFlowDto,
} from '@nfos/shared';
import { useCashFlow } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { SegmentedControl } from '@/components/ui/segmented-control.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  StatementFooter,
  StatementModeBridge,
  StatementNote,
  StatementPageHeader,
  StatementTable,
  StatementTieOut,
  formatPeriodShort,
  presentStatementFigure,
  statementCsv,
  useStatementMode,
  type StatementRow,
} from '@/components/statements';
import { APP_PERIOD_LABELS, periodRange, type AppPeriod } from '@/mode';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * The Cash Flow Statement (FR-154).
 *
 * Read-only, like every other statement: each figure is the Report
 * Service's own `display` string and the only thing React decides is where
 * it sits. Nothing on this page subtracts, totals or classifies anything —
 * including the reconciliation between the two presentations, which the
 * backend computes and phrases (A6).
 *
 * ── Two presentations, one request ─────────────────────────────────────
 *
 * FR-154: "Direct is the default; indirect is available in Accounting
 * Mode." The switch below therefore appears only in Accounting mode, and a
 * Simple-mode reader always gets the direct presentation — which is the
 * point of the rule rather than a limitation of it. The direct presentation
 * says money came in from customers and went out to suppliers; the indirect
 * one starts from profit and reconciles it, which is unreadable without
 * knowing why depreciation is added back to a profit figure.
 *
 * Both presentations arrive in ONE response, so the switch re-renders and
 * never re-fetches. That is not only a speed decision: two requests would
 * be two moments, and a reader flipping between them could be comparing two
 * different sets of books.
 *
 * ── C-01, which matters more here than anywhere else ───────────────────
 *
 * Half the lines on this statement are money leaving, and none of them is
 * coloured. Negative operating cash flow is a fact about a period, not an
 * error, and a red figure would tell a founder the software had found
 * something wrong when it had found something ordinary. The parentheses on
 * a negative are the server's decision (RS-11) and are not re-taken here.
 */

type Presentation = 'DIRECT' | 'INDIRECT';

function StatementSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Cash Flow Statement">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-[28rem] w-full" />
    </div>
  );
}

/**
 * D3 / FR-158: where a subtotal's entries live.
 *
 * The GENERAL LEDGER for the same period, not a trial balance at the end
 * date. A cash flow figure is a movement over a stretch of time, and the
 * entries behind it are the ones dated inside that stretch — which is
 * exactly what the general ledger for the period lists and exactly what a
 * position at a single date does not.
 */
function totalsDrillTo(startDate: string, endDate: string): string {
  return `/reports/general-ledger?startDate=${startDate}&endDate=${endDate}`;
}

function sectionRows(
  section: CashFlowSectionDto,
  key: string,
  sectionLabel: string,
  totalLabel: string,
  drill: string,
): StatementRow[] {
  return [
    { key: `${key}-head`, kind: 'section', label: sectionLabel },
    ...section.lines.map<StatementRow>((line, index) => ({
      key: `${key}-${line.accountCode ?? index}`,
      kind: 'line',
      label: line.label,
      accountCode: line.accountCode,
      figure: line.figure,
      drillTo: line.accountCode ? `/chart-of-accounts/${line.accountCode}` : drill,
    })),
    {
      key: `${key}-total`,
      kind: 'subtotal',
      label: totalLabel,
      figure: section.total,
      drillTo: drill,
    },
  ];
}

/** A group of adjustment lines inside the indirect presentation's operating
 * section. Rendered only when it has lines: an empty "adjustments" heading
 * with nothing under it reads as data that failed to load. */
function adjustmentRows(
  section: CashFlowSectionDto,
  key: string,
  heading: string,
  drill: string,
): StatementRow[] {
  if (section.lines.length === 0) return [];
  return [
    { key: `${key}-head`, kind: 'line', label: heading },
    ...section.lines.map<StatementRow>((line, index) => ({
      key: `${key}-${line.accountCode ?? index}`,
      kind: 'line',
      // T-06: each one is a component of the heading above it.
      indent: true,
      label: line.label,
      accountCode: line.accountCode,
      figure: line.figure,
      drillTo: line.accountCode ? `/chart-of-accounts/${line.accountCode}` : drill,
    })),
  ];
}

/** The route component: everything below renders in the reader's own mode
 * (§2.1) — the same figures, a different vocabulary (D4). */
export function CashFlowPage() {
  return (
    <StatementModeBridge>
      <CashFlowScreen />
    </StatementModeBridge>
  );
}

/** FR-154's period presets, from the mode system's own definitions — the
 * one answer to "what does *this quarter* mean". `ALL_TIME` is not offered:
 * a cash flow statement with no start date has no beginning cash, and a
 * statement of the CHANGE in cash without one is not the statement. */
const PERIOD_PRESETS: readonly AppPeriod[] = [
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_QUARTER',
  'THIS_YEAR',
];

function CashFlowScreen() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [comparativeStartDate, setComparativeStartDate] = useState('');
  const [comparativeEndDate, setComparativeEndDate] = useState('');
  const [presentation, setPresentation] = useState<Presentation>('DIRECT');
  const { mode, labelFor } = useStatementMode();

  // FR-154. The switch exists only in Accounting mode, so a Simple-mode
  // reader can never be left looking at the indirect presentation — which
  // would be the same figures presented in a way that needs the reader to
  // already understand them.
  const shown: Presentation = mode === 'ACCOUNTING' ? presentation : 'DIRECT';

  const { data, isLoading, isError, error } = useCashFlow({
    startDate,
    endDate,
    ...(comparativeStartDate ? { comparativeStartDate } : {}),
    ...(comparativeEndDate ? { comparativeEndDate } : {}),
  });

  function applyPreset(preset: AppPeriod) {
    const range = periodRange(preset, new Date());
    if (!range.from) return;
    setStartDate(range.from);
    setEndDate(range.to);
  }

  const rows = useMemo<StatementRow[]>(() => {
    if (!data) return [];
    const drill = totalsDrillTo(startDate, endDate);
    const body =
      shown === 'DIRECT'
        ? directRows(data.direct, labelFor, drill)
        : indirectRows(data.indirect, labelFor, drill);

    const netChange =
      shown === 'DIRECT' ? data.direct.netChangeInCash : data.indirect.netChangeInCash;

    return [
      ...body,
      {
        key: 'net-change',
        kind: 'subtotal',
        label: labelFor('NET_CHANGE_IN_CASH'),
        figure: netChange,
        drillTo: drill,
      },
      {
        key: 'beginning-cash',
        kind: 'line',
        label: labelFor('BEGINNING_CASH'),
        figure: data.beginningCash,
        drillTo: drill,
      },
      {
        key: 'ending-cash',
        kind: 'total',
        label: labelFor('ENDING_CASH'),
        figure: data.endingCash,
        drillTo: drill,
      },
    ];
  }, [data, shown, startDate, endDate, labelFor]);

  return (
    <div className="statement-page space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to="/reports">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Reports
        </Link>
      </Button>

      {/* FR-185 — what to DO with it, not what it means. */}
      <HowToReadThis report="cash-flow" className="print:hidden" />

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="text-sm text-muted-foreground">Period</span>
        {PERIOD_PRESETS.map((preset) => (
          <Button key={preset} variant="outline" size="sm" onClick={() => applyPreset(preset)}>
            {APP_PERIOD_LABELS[preset]}
          </Button>
        ))}
      </div>

      {/* FR-154: "Direct is the default; indirect is available in Accounting
          Mode." A radiogroup rather than two toggles, for the reason
          `SegmentedControl`'s own header gives: this switch changes every
          line on the screen, so a reader who cannot tell the two are
          exclusive cannot tell what they are looking at. */}
      {mode === 'ACCOUNTING' ? (
        <div className="print:hidden">
          <SegmentedControl
            label="How to show it"
            showLabel
            value={presentation}
            onValueChange={setPresentation}
            options={[
              { value: 'DIRECT', label: 'The money that moved' },
              { value: 'INDIRECT', label: 'Starting from profit' },
            ]}
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="cash-flow-start">From</Label>
          <Input
            id="cash-flow-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cash-flow-end">To</Label>
          <Input
            id="cash-flow-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cash-flow-comparative-start">Compare from (optional)</Label>
          <Input
            id="cash-flow-comparative-start"
            type="date"
            value={comparativeStartDate}
            onChange={(e) => setComparativeStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cash-flow-comparative-end">Compare to (optional)</Label>
          <Input
            id="cash-flow-comparative-end"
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
        {data ? (
          <CashFlowBody
            report={data}
            rows={rows}
            shown={shown}
            startDate={startDate}
            endDate={endDate}
          />
        ) : null}
      </QueryBoundary>
    </div>
  );
}

type LabelFor = ReturnType<typeof useStatementMode>['labelFor'];

function directRows(direct: DirectCashFlowDto, labelFor: LabelFor, drill: string): StatementRow[] {
  const rows = [
    ...sectionRows(
      direct.operating,
      'direct-operating',
      labelFor('OPERATING_ACTIVITIES', direct.operating.title),
      'Net cash from operating activities',
      drill,
    ),
    ...sectionRows(
      direct.investing,
      'direct-investing',
      labelFor('INVESTING_ACTIVITIES', direct.investing.title),
      'Net cash from investing activities',
      drill,
    ),
    ...sectionRows(
      direct.financing,
      'direct-financing',
      labelFor('FINANCING_ACTIVITIES', direct.financing.title),
      'Net cash from financing activities',
      drill,
    ),
  ];
  // The unclassified section is rendered only when it holds something. Its
  // note is shown either way, below the table — an empty section here would
  // read as data that failed to load, where the note says in words that
  // every taka was placed.
  if (direct.unclassified.lines.length > 0) {
    rows.push(
      ...sectionRows(
        direct.unclassified,
        'direct-unclassified',
        labelFor('UNCLASSIFIED_ACTIVITIES', direct.unclassified.title),
        'Total not classified to an activity',
        drill,
      ),
    );
  }
  return rows;
}

function indirectRows(
  indirect: IndirectCashFlowDto,
  labelFor: LabelFor,
  drill: string,
): StatementRow[] {
  const rows: StatementRow[] = [
    {
      key: 'indirect-operating-head',
      kind: 'section',
      label: labelFor('OPERATING_ACTIVITIES', 'Cash Flows from Operating Activities'),
    },
    {
      key: 'indirect-net-income',
      kind: 'line',
      label: labelFor('NET_INCOME'),
      figure: indirect.netIncome,
      drillTo: drill,
    },
    ...adjustmentRows(
      indirect.nonCashAdjustments,
      'indirect-non-cash',
      labelFor('NON_CASH_ADJUSTMENTS', indirect.nonCashAdjustments.title),
      drill,
    ),
    ...adjustmentRows(
      indirect.reclassifiedItems,
      'indirect-reclassified',
      labelFor('RECLASSIFIED_ITEMS', indirect.reclassifiedItems.title),
      drill,
    ),
    ...adjustmentRows(
      indirect.workingCapitalChanges,
      'indirect-working-capital',
      labelFor('WORKING_CAPITAL_CHANGES', indirect.workingCapitalChanges.title),
      drill,
    ),
    {
      key: 'indirect-operating-total',
      kind: 'subtotal',
      label: 'Net cash from operating activities',
      figure: indirect.operatingTotal,
      drillTo: drill,
    },
    ...sectionRows(
      indirect.investing,
      'indirect-investing',
      labelFor('INVESTING_ACTIVITIES', indirect.investing.title),
      'Net cash from investing activities',
      drill,
    ),
    ...sectionRows(
      indirect.financing,
      'indirect-financing',
      labelFor('FINANCING_ACTIVITIES', indirect.financing.title),
      'Net cash from financing activities',
      drill,
    ),
  ];
  if (indirect.unclassified.lines.length > 0) {
    rows.push(
      ...sectionRows(
        indirect.unclassified,
        'indirect-unclassified',
        labelFor('UNCLASSIFIED_ACTIVITIES', indirect.unclassified.title),
        'Total not classified to an activity',
        drill,
      ),
    );
  }
  return rows;
}

function CashFlowBody({
  report,
  rows,
  shown,
  startDate,
  endDate,
}: {
  report: CashFlowStatementDto;
  rows: StatementRow[];
  shown: Presentation;
  startDate: string;
  endDate: string;
}) {
  const { mode, labelFor, showAccountCodes } = useStatementMode();
  const hasComparative = report.header.comparativePeriodStart !== null;
  const periodLabel = formatPeriodShort(
    report.header.periodStart ?? startDate,
    report.header.periodEnd ?? endDate,
  );
  const comparativeLabel =
    report.header.comparativePeriodStart && report.header.comparativePeriodEnd
      ? formatPeriodShort(report.header.comparativePeriodStart, report.header.comparativePeriodEnd)
      : null;
  const unclassified =
    shown === 'DIRECT' ? report.direct.unclassified : report.indirect.unclassified;

  // FR-157 / FR-202: the same rows the table renders, so the file and the
  // screen cannot drift apart. No figure is recomputed here.
  function handleExport() {
    const csv = statementCsv(rows, {
      amountLabel: periodLabel,
      comparativeLabel,
      varianceLabel: labelFor('CHANGE'),
      includeAccountCodes: showAccountCodes,
    });
    downloadCsv(
      `cash-flow-${shown.toLowerCase()}-${(report.header.periodEnd ?? endDate).slice(0, 10)}.csv`,
      csv.headers,
      csv.rows,
    );
  }

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={report.header}
        title={labelFor('CASH_FLOW', report.header.title)}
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
        caption={`${labelFor('CASH_FLOW', report.header.title)} for ${periodLabel}`}
        summary={
          'Grouped by what the money was for. A figure in brackets is money leaving. Indented ' +
          'lines are a component of the line above them. A rule above a figure marks a subtotal; ' +
          'a double rule beneath one marks the closing figure. Every figure links to the entries ' +
          'behind it.'
        }
        rowHeaderLabel=""
        amountLabel={periodLabel}
        comparativeLabel={comparativeLabel}
        varianceLabel={labelFor('CHANGE')}
        rows={rows}
        minWidthClassName={hasComparative ? 'min-w-[760px]' : 'min-w-[560px]'}
      />

      {/* TR-RPT-02 / INV-10 — asserted in the footer, in words, rather than
          leaving the reader to compare two figures on two screens. */}
      <StatementTieOut tieOut={report.movementTieOut} />
      <StatementTieOut tieOut={report.endingCashTieOut} />

      {/* TR-RPT-01. Shown in Accounting mode only, because it is a statement
          ABOUT the two presentations, and a Simple-mode reader has not been
          told there are two. The invariant is asserted for both readers on
          the server either way; this is where it is displayed. */}
      {mode === 'ACCOUNTING' ? (
        <>
          <StatementTieOut tieOut={report.presentationsAgree} />
          <StatementNote title="The two presentations, section by section">
            <ul className="space-y-2">
              {report.comparison.map((row) => (
                <li key={row.activity + row.label} className="tabular-nums">
                  <span className="text-foreground">{row.label}</span> —{' '}
                  {presentStatementFigure(row.direct.display)} against{' '}
                  {presentStatementFigure(row.indirect.display)}, a difference of{' '}
                  {presentStatementFigure(row.difference.display)}.{' '}
                  <span className="font-sans">{row.explanation}</span>
                </li>
              ))}
            </ul>
          </StatementNote>
        </>
      ) : null}

      {/* The unclassified section's note is shown whether or not the section
          rendered: when it is empty the note says every taka was placed,
          which an absent section cannot. */}
      {unclassified.note ? (
        <StatementNote title={labelFor('UNCLASSIFIED_ACTIVITIES', unclassified.title)}>
          <p>{unclassified.note}</p>
        </StatementNote>
      ) : null}

      {/* The note for the presentation ON SCREEN, then the notes that are
          true of the statement whichever one is showing. The split is the
          server's: a Simple-mode reader is never offered the second
          presentation, so a paragraph explaining it would describe something
          that is not there. */}
      <StatementNote title="What this statement is for">
        <p>
          {shown === 'DIRECT' ? report.direct.presentationNote : report.indirect.presentationNote}
        </p>
        {report.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </StatementNote>

      <StatementFooter header={report.header} />
    </div>
  );
}
