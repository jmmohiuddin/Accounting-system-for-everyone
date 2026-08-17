import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type { IncomeStatementDto, IncomeStatementSectionDto, ReportBasisDto } from '@nfos/shared';
import { useIncomeStatement } from '@/query';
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
  formatPeriodShort,
  presentStatementFigure,
  statementCsv,
  useStatementMode,
  type StatementRow,
} from '@/components/statements';
import { APP_PERIOD_LABELS, periodRange, type AppPeriod } from '@/mode';
import { formatMoney, formatPercent } from '@/lib/format-money.js';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * The Income Statement (FR-152, AC-158). Read-only: Revenue → COGS →
 * Gross Profit → Operating Expenses → Operating Income → Other Income →
 * Other Expenses → Income Tax Expense → Net Income, in the backend's own
 * order, with the backend's own figures.
 *
 * The two structurally empty sections in this build each say so on one line
 * (`cogsNote`, `incomeTaxNote`) rather than rendering an empty section — an
 * empty section reads as missing data rather than as the absence of a cost.
 */

function StatementSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Income Statement">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-[28rem] w-full" />
    </div>
  );
}

function totalsDrillTo(endDate: string): string {
  return `/reports/trial-balance?asOf=${endDate}`;
}

/**
 * FR-152's period presets.
 *
 * The definitions come from `periodRange` in the mode system rather than
 * from month arithmetic written here. That module owns the one answer to
 * "what does *this quarter* mean", and its own comment says why: two
 * screens that each work it out for themselves are two screens that will
 * eventually disagree about the same word. `ALL_TIME` is deliberately not
 * offered — it has no lower bound, and an income statement without a start
 * date is not an income statement.
 */
const PERIOD_PRESETS: readonly AppPeriod[] = [
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_QUARTER',
  'THIS_YEAR',
];

function sectionRows(
  section: IncomeStatementSectionDto,
  sectionKey: string,
  sectionLabel: string,
  totalLabel: string,
  endDate: string,
): StatementRow[] {
  return [
    { key: `${sectionKey}-head`, kind: 'section', label: sectionLabel },
    ...section.lines.map<StatementRow>((line) => ({
      key: `${sectionKey}-${line.accountCode}`,
      kind: 'line',
      label: line.accountName,
      accountCode: line.accountCode,
      figure: line.figure,
      drillTo: `/chart-of-accounts/${line.accountCode}`,
    })),
    {
      key: `${sectionKey}-total`,
      kind: 'subtotal',
      label: totalLabel,
      figure: section.total,
      drillTo: totalsDrillTo(endDate),
    },
  ];
}

/** The route component: everything below renders in the reader's own mode
 * (§2.1) — the same figures, a different vocabulary (D4). */
export function IncomeStatementPage() {
  return (
    <StatementModeBridge>
      <IncomeStatementScreen />
    </StatementModeBridge>
  );
}

function IncomeStatementScreen() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [comparativeStartDate, setComparativeStartDate] = useState('');
  const [comparativeEndDate, setComparativeEndDate] = useState('');
  const [basis, setBasis] = useState<ReportBasisDto>('ACCRUAL');
  const { labelFor } = useStatementMode();

  const { data, isLoading, isError, error } = useIncomeStatement({
    startDate,
    endDate,
    ...(comparativeStartDate ? { comparativeStartDate } : {}),
    ...(comparativeEndDate ? { comparativeEndDate } : {}),
    basis,
  });

  function applyPreset(preset: AppPeriod) {
    const range = periodRange(preset, new Date());
    if (!range.from) return;
    setStartDate(range.from);
    setEndDate(range.to);
  }

  const rows = useMemo<StatementRow[]>(() => {
    if (!data) return [];
    const drill = totalsDrillTo(endDate);
    const out: StatementRow[] = [
      ...sectionRows(
        data.revenue,
        'revenue',
        labelFor('REVENUE', data.revenue.title),
        `Total ${labelFor('REVENUE', data.revenue.title).toLowerCase()}`,
        endDate,
      ),
      // T-06: both deductions are a component of the sales line above them.
      {
        key: 'sales-returns',
        kind: 'line',
        label: labelFor('SALES_RETURNS'),
        indent: true,
        figure: data.salesReturns,
        drillTo: drill,
      },
      {
        key: 'sales-discounts',
        kind: 'line',
        label: labelFor('SALES_DISCOUNTS'),
        indent: true,
        figure: data.salesDiscounts,
        drillTo: drill,
      },
      {
        key: 'net-sales',
        kind: 'subtotal',
        label: labelFor('NET_SALES'),
        figure: data.netSales,
        drillTo: drill,
      },
    ];

    // An empty cost-of-sales section is not rendered at all — `cogsNote`
    // below says in words why there is nothing here, which an empty section
    // with a zero total would not.
    if (data.costOfGoodsSold.lines.length > 0) {
      out.push(
        ...sectionRows(
          data.costOfGoodsSold,
          'cogs',
          labelFor('COST_OF_GOODS_SOLD', data.costOfGoodsSold.title),
          `Total ${labelFor('COST_OF_GOODS_SOLD', data.costOfGoodsSold.title).toLowerCase()}`,
          endDate,
        ),
      );
    }

    out.push({
      key: 'gross-profit',
      kind: 'subtotal',
      label: labelFor('GROSS_PROFIT'),
      figure: data.grossProfit,
      drillTo: drill,
    });

    out.push(
      ...sectionRows(
        data.operatingExpenses,
        'operating-expenses',
        labelFor('OPERATING_EXPENSES', data.operatingExpenses.title),
        `Total ${labelFor('OPERATING_EXPENSES', data.operatingExpenses.title).toLowerCase()}`,
        endDate,
      ),
      {
        key: 'operating-income',
        kind: 'subtotal',
        label: labelFor('OPERATING_INCOME'),
        figure: data.operatingIncome,
        drillTo: drill,
      },
    );

    if (data.otherIncome.lines.length > 0) {
      out.push(
        ...sectionRows(
          data.otherIncome,
          'other-income',
          labelFor('OTHER_INCOME', data.otherIncome.title),
          `Total ${labelFor('OTHER_INCOME', data.otherIncome.title).toLowerCase()}`,
          endDate,
        ),
      );
    }
    if (data.otherExpenses.lines.length > 0) {
      out.push(
        ...sectionRows(
          data.otherExpenses,
          'other-expenses',
          labelFor('OTHER_EXPENSES', data.otherExpenses.title),
          `Total ${labelFor('OTHER_EXPENSES', data.otherExpenses.title).toLowerCase()}`,
          endDate,
        ),
      );
    }

    out.push(
      {
        key: 'income-before-tax',
        kind: 'subtotal',
        label: labelFor('INCOME_BEFORE_TAX'),
        figure: data.incomeBeforeTax,
        drillTo: drill,
      },
      {
        // RS-12: its own line, whether or not a tax module is enabled.
        key: 'income-tax-expense',
        kind: 'line',
        label: labelFor('INCOME_TAX_EXPENSE'),
        figure: data.incomeTaxExpense,
        drillTo: drill,
      },
      {
        key: 'net-income',
        kind: 'total',
        label: labelFor('NET_INCOME'),
        figure: data.netIncome,
        drillTo: drill,
      },
    );

    return out;
  }, [data, endDate, labelFor]);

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
      <HowToReadThis report="income-statement" className="print:hidden" />

      {/* FR-152: the periods a reader actually asks for, named. Typing two
          dates to see last month is a chore that gets done wrong — the 30th
          of a 31-day month, or last year's month at the turn of the year. */}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="text-sm text-muted-foreground">Period</span>
        {PERIOD_PRESETS.map((preset) => (
          <Button key={preset} variant="outline" size="sm" onClick={() => applyPreset(preset)}>
            {APP_PERIOD_LABELS[preset]}
          </Button>
        ))}
      </div>

      {/*
        FR-155 — the basis toggle.

        A radiogroup, not two toggle buttons, and `SegmentedControl`'s own
        header explains why in the exact terms this control needs: switching
        between these two changes EVERY figure on the screen, so a user who
        cannot tell the options are mutually exclusive cannot tell what they
        are looking at.

        The labels lead with what the basis MEANS and put the accounting word
        after it. "Cash basis" alone is a term a founder has to already know;
        "When the money moved" is the same choice, answerable without
        knowing it.
      */}
      <div className="print:hidden">
        <SegmentedControl
          label="Count income and costs"
          showLabel
          value={basis}
          onValueChange={setBasis}
          options={[
            { value: 'ACCRUAL', label: 'When the work was done' },
            { value: 'CASH', label: 'When the money moved' },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="income-statement-start">From</Label>
          <Input
            id="income-statement-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="income-statement-end">To</Label>
          <Input
            id="income-statement-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="income-statement-comparative-start">Compare from (optional)</Label>
          <Input
            id="income-statement-comparative-start"
            type="date"
            value={comparativeStartDate}
            onChange={(e) => setComparativeStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="income-statement-comparative-end">Compare to (optional)</Label>
          <Input
            id="income-statement-comparative-end"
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
        {data ? <IncomeStatementBody report={data} rows={rows} /> : null}
      </QueryBoundary>
    </div>
  );
}

function IncomeStatementBody({
  report,
  rows,
}: {
  report: IncomeStatementDto;
  rows: StatementRow[];
}) {
  const { labelFor, showAccountCodes } = useStatementMode();
  const { header } = report;
  const periodLabel =
    header.periodStart && header.periodEnd
      ? formatPeriodShort(header.periodStart, header.periodEnd)
      : labelFor('AMOUNT');
  const comparativeLabel =
    header.comparativePeriodStart && header.comparativePeriodEnd
      ? formatPeriodShort(header.comparativePeriodStart, header.comparativePeriodEnd)
      : null;

  // FR-157 / FR-202: the same rows the table renders, so the file and the
  // screen cannot drift apart. No figure is recomputed here.
  function handleExport() {
    const csv = statementCsv(rows, {
      amountLabel: periodLabel,
      comparativeLabel,
      varianceLabel: labelFor('CHANGE'),
      includeAccountCodes: showAccountCodes,
    });
    const from = (header.periodStart ?? '').slice(0, 10);
    const to = (header.periodEnd ?? '').slice(0, 10);
    downloadCsv(`income-statement-${from}-to-${to}.csv`, csv.headers, csv.rows);
  }

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={header}
        title={labelFor('INCOME_STATEMENT', header.title)}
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
        caption={`${labelFor('INCOME_STATEMENT', header.title)} for ${periodLabel}`}
        summary={
          'Sales first, then what those sales cost, then what is left, then running costs, ' +
          'then the profit. Indented lines are a component of the line above them. A rule ' +
          'above a figure marks a subtotal; a double rule beneath one marks the final total.'
        }
        amountLabel={periodLabel}
        comparativeLabel={comparativeLabel}
        varianceLabel={labelFor('CHANGE')}
        rows={rows}
        minWidthClassName={comparativeLabel ? 'min-w-[720px]' : 'min-w-[520px]'}
      />

      {/*
        FR-155 — what the basis change did, on the statement itself.

        Rendered only on a cash-basis statement, because `cashBasis` is null
        on an accrual one: no filter ran, which is a different fact from a
        filter that changed nothing. Every figure and every sentence here is
        the server's (A6) — the browser does not subtract one basis from the
        other, and could not, since it never has both.
      */}
      {report.cashBasis && (
        <StatementNote title="What counting by money moved changed">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">
              Income and costs the money-moved view removed and brought in
            </caption>
            <tbody>
              {(
                [
                  [
                    'Income earned but not yet received — left out',
                    report.cashBasis.adjustments.revenueRemoved,
                  ],
                  [
                    'Money received for other periods — brought in',
                    report.cashBasis.adjustments.revenueAddedBack,
                  ],
                  [
                    'Costs incurred but not yet paid — left out',
                    report.cashBasis.adjustments.expenseRemoved,
                  ],
                  [
                    'Money paid for other periods — brought in',
                    report.cashBasis.adjustments.expenseAddedBack,
                  ],
                  [
                    'Wear on equipment — left out entirely',
                    report.cashBasis.adjustments.nonCashExpenseExcluded,
                  ],
                ] as const
              ).map(([label, amount]) => (
                <tr key={label} className="border-b border-border">
                  <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">
                    {label}
                  </th>
                  <td className="py-1.5 text-right tabular-nums text-foreground">
                    {formatMoney(amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.cashBasis.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </StatementNote>
      )}

      <StatementNote title={labelFor('GROSS_MARGIN')}>
        {/* N-06: one decimal. N-07: a margin on no sales is undefined and
            says so, rather than rendering as a zero the reader would act
            on. AC-172: computed on NET sales, never gross.

            On a cash basis there is NO gross margin: the server sends null
            and `formatPercent` renders the undefined case, with `cogsNote`
            below saying why in full. A percentage invented here would be the
            exact misstatement TR-RPT-03 forbids. */}
        <p className="tabular-nums">
          {formatPercent(report.grossProfitMarginPercent)}
          {' — '}
          {presentStatementFigure(report.grossProfit.display)} on net sales of{' '}
          {presentStatementFigure(report.netSales.display)}.
        </p>
        <p>{report.netSalesNote}</p>
      </StatementNote>

      {/* Rendered rather than summarised: the wording is the backend's and
          it is what stops a zero being read as "no cost" or "no tax owed". */}
      <StatementNote title={labelFor('COST_OF_GOODS_SOLD')}>
        <p>{report.cogsNote}</p>
      </StatementNote>

      <StatementNote title={labelFor('INCOME_TAX_EXPENSE')}>
        <p>{report.incomeTaxNote}</p>
      </StatementNote>

      <StatementFooter header={header} />
    </div>
  );
}
