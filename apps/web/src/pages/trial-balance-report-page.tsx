import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, Printer, Scale } from 'lucide-react';
import type { AccountType, TrialBalanceDto, TrialBalanceScopeDto } from '@nfos/shared';
import { useTrialBalance } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { EmptyState } from '@/components/empty-state.js';
import {
  StatementFooter,
  StatementModeProvider,
  StatementNote,
  StatementPageHeader,
  StatementTable,
  formatStatementDate,
  statementCsv,
  useStatementMode,
  type StatementRow,
} from '@/components/statements';
import { ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from '@/lib/account-type.js';
import { downloadCsv } from '@/lib/csv-export.js';

/**
 * The Trial Balance (FR-60…FR-63).
 *
 * Entirely read-only. Every figure — each line's debit/credit balance, the
 * report totals, the balanced verdict, the abnormal-balance flags and the
 * limitations wording — is the backend's Report Service output verbatim;
 * React never sums a column or nets a balance. Search and type filtering
 * only narrow which already-fetched rows are shown, and never touch the
 * totals row, which stays the backend's total for the WHOLE report.
 *
 * ── Why this screen is always in Accounting vocabulary ──────────────────
 *
 * "Trial balance", "debit" and "credit" are all Tier 1 terms, hard-banned
 * in Simple mode (§13.3), and a trial balance without its two columns is
 * not a trial balance. §2.1 resolves this by hiding the surface from Simple
 * mode entirely rather than paraphrasing it, so the page renders in
 * Accounting vocabulary unconditionally and the mode system keeps the route
 * out of a Simple-mode sidebar — see `ACCOUNTING_ONLY_STATEMENT_ROUTES`,
 * which the Reports index now consults for exactly this reason.
 */

/**
 * The two money columns, named once.
 *
 * The CSV export's header row is non-DOM output: `findTier1Violations()`
 * walks a rendered tree, so it structurally cannot see a downloaded file,
 * and "Debit,Credit" in an exported header is precisely the case §13.3
 * calls out ("including … PDF exports"). Taking both from one constant
 * means the file and the screen cannot drift apart — and both stay in
 * Accounting vocabulary deliberately, because §2.1 resolves this screen by
 * hiding it from Simple mode rather than paraphrasing it. A trial balance
 * whose columns were renamed would not be a trial balance, and a file whose
 * header disagreed with the screen it came from would be worse than either.
 */
const MONEY_COLUMNS = ['Debit', 'Credit'] as const;

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Trial Balance">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function TrialBalanceReportPage() {
  const [searchParams] = useSearchParams();
  // Every statement's subtotals and totals drill through to here at their
  // own as-at date (D3), so the date arrives in the URL.
  const [asOf, setAsOf] = useState(searchParams.get('asOf') ?? '');
  const [scope, setScope] = useState<TrialBalanceScopeDto>('ADJUSTED');
  const [search, setSearch] = useState('');
  const [type, setType] = useState<AccountType | ''>('');

  const {
    data: report,
    isLoading,
    isError,
    error,
  } = useTrialBalance({ ...(asOf ? { asOf } : {}), scope });

  const filteredLines = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.lines.filter((line) => {
      if (
        q &&
        !line.accountName.toLowerCase().includes(q) &&
        !line.accountCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (type && line.type !== type) return false;
      return true;
    });
  }, [report, search, type]);

  return (
    // The one statement that is Accounting-mode by construction.
    <StatementModeProvider mode="ACCOUNTING">
      <div className="statement-page space-y-6 p-6 print:p-0">
        <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
          <Link to="/reports">
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Back to Reports
          </Link>
        </Button>

        {/* FR-185 — every report says what to DO with it, not what it
            means. Closed by default and hidden in print (Document 8 §14). */}
        <HowToReadThis report="trial-balance" className="print:hidden" />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 print:hidden">
          <div className="space-y-1.5">
            <Label htmlFor="trial-balance-as-of">As at</Label>
            <Input
              id="trial-balance-as-of"
              type="date"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trial-balance-scope">Scope</Label>
            <Select
              id="trial-balance-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as TrialBalanceScopeDto)}
            >
              <option value="ADJUSTED">Adjusted</option>
              <option value="UNADJUSTED">Unadjusted</option>
            </Select>
          </div>
        </div>

        <QueryBoundary
          isLoading={isLoading}
          isError={isError}
          error={error}
          loadingFallback={<ReportSkeleton />}
        >
          {report && (
            <TrialBalanceBody
              report={report}
              filteredLines={filteredLines}
              search={search}
              onSearchChange={setSearch}
              type={type}
              onTypeChange={setType}
            />
          )}
        </QueryBoundary>
      </div>
    </StatementModeProvider>
  );
}

function TrialBalanceBody({
  report,
  filteredLines,
  search,
  onSearchChange,
  type,
  onTypeChange,
}: {
  report: TrialBalanceDto;
  filteredLines: TrialBalanceDto['lines'];
  search: string;
  onSearchChange: (value: string) => void;
  type: AccountType | '';
  onTypeChange: (value: AccountType | '') => void;
}) {
  const asOfLabel = formatStatementDate(report.asOf);
  const { showAccountCodes } = useStatementMode();

  const rows = useMemo<StatementRow[]>(
    () => [
      ...filteredLines.map<StatementRow>((line) => {
        const typeLabel = ACCOUNT_TYPE_LABEL[line.type];
        return {
          key: line.accountCode,
          kind: 'line',
          label: line.accountName,
          accountCode: line.accountCode,
          note: (
            <>
              <span className="text-muted-foreground">{typeLabel}</span>
              {line.isAbnormal ? (
                <>
                  {' '}
                  {/* D6/C-02: the flag is a word as well as a colour, and the
                      explanation says what an abnormal balance usually means
                      in this account type (FR-62). */}
                  <Badge variant="warning">Abnormal</Badge>{' '}
                  <span className="text-muted-foreground">{line.abnormalExplanation}</span>
                </>
              ) : null}
            </>
          ),
          // The same string the note above renders, so the file's Type
          // column and the screen's cannot say different things.
          extra: typeLabel,
          moneyValues: [line.debitBalance, line.creditBalance],
          drillTo: `/chart-of-accounts/${line.accountCode}`,
        };
      }),
      {
        key: 'total',
        kind: 'total',
        label: 'Total',
        moneyValues: [report.totalDebit, report.totalCredit],
      },
    ],
    [filteredLines, report.totalDebit, report.totalCredit],
  );

  /**
   * FR-60 in a file, not only on a screen.
   *
   * The export used to walk `filteredLines` a second time and emit the
   * account rows alone. That produced a file with no totals row and no
   * verdict — the two things FR-60 requires a trial balance to state — and,
   * worse, a file that a filtered screen and an unfiltered screen produce
   * indistinguishable versions of: nothing in it said that 3 of 47 accounts
   * were listed, so a partial export reads as a complete trial balance that
   * happens not to balance.
   *
   * It now serialises the SAME `rows` the table renders, which carries the
   * backend's own totals row, and appends the backend's verdict plus — when
   * a filter is active — a sentence saying so. Nothing is computed here:
   * every figure is a string the Report Service produced, and the two
   * numbers in the filtered sentence are array lengths (A6).
   */
  function handleExport() {
    const filtered = filteredLines.length !== report.lines.length;
    const csv = statementCsv(rows, {
      moneyColumnLabels: MONEY_COLUMNS,
      extraLabel: 'Type',
      includeAccountCodes: showAccountCodes,
      notes: [
        report.verdict,
        ...(filtered
          ? [
              `Filtered — ${filteredLines.length} of ${report.lines.length} accounts are ` +
                'listed above. The Total row is the report’s own total for all of them ' +
                'and does not change when the list is filtered, so the listed rows will not ' +
                'add up to it.',
            ]
          : []),
      ],
    });
    downloadCsv(`trial-balance-${report.asOf.slice(0, 10)}.csv`, csv.headers, csv.rows);
  }

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={report.header}
        /* The backend's own title, because it carries the scope:
           "Adjusted Trial Balance" vs "Unadjusted Trial Balance" is a
           distinction this page's reader needs and one the terminology
           dictionary does not draw. */
        title={report.header.title}
        actions={
          <>
            <Badge variant={report.balanced ? 'success' : 'destructive'}>
              {report.balanced ? 'Balanced' : 'Not Balanced'}
            </Badge>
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

      {report.lines.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
          <div className="space-y-1.5">
            <Label htmlFor="trial-balance-search">Search</Label>
            <Input
              id="trial-balance-search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search by name or code…"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trial-balance-type-filter">Type</Label>
            <Select
              id="trial-balance-type-filter"
              value={type}
              onChange={(e) => onTypeChange(e.target.value as AccountType | '')}
            >
              <option value="">All types</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}

      {report.lines.length === 0 ? (
        <EmptyState
          icon={Scale}
          title="No account activity yet"
          description="Every account currently has a zero balance, so there's nothing to list. Post a journal entry to see it here."
        />
      ) : filteredLines.length === 0 ? (
        <EmptyState
          icon={Scale}
          title="No accounts match these filters"
          description="Try clearing a filter or searching for a different name."
        />
      ) : (
        <StatementTable
          caption={`${report.header.title} as at ${asOfLabel}`}
          summary={
            'One row per account, with its balance in the debit or the credit column. The ' +
            'double rule beneath the last row marks the report totals, which are the ' +
            "backend's totals for the whole report and do not change when the list is " +
            'filtered.'
          }
          rowHeaderLabel="Account"
          moneyColumnLabels={MONEY_COLUMNS}
          rows={rows}
          minWidthClassName="min-w-[560px]"
        />
      )}

      {/* FR-60: the verdict in words, not left to the reader to compare two
          totals by eye. */}
      <StatementNote title="Does it balance?">
        <p>{report.verdict}</p>
      </StatementNote>

      {/* FR-63 / AC-078: what a trial balance CANNOT catch. A required
          honesty feature — a balanced trial balance is routinely read as
          "the books are correct", and three of the commonest mistakes pass
          it cleanly. The backend supplies the wording; it is shown in full
          rather than summarised away. */}
      <StatementNote title="What this report cannot catch">
        <p>{report.limitations.summary}</p>
        <dl className="space-y-2">
          {report.limitations.cannotCatch.map((limitation) => (
            <div key={limitation.mistake}>
              <dt className="font-medium text-foreground">{limitation.mistake}</dt>
              <dd>{limitation.whyItStillBalances}</dd>
            </div>
          ))}
        </dl>
        <p>{report.limitations.whatCatchesThem}</p>
      </StatementNote>

      <StatementFooter header={report.header} />
    </div>
  );
}
