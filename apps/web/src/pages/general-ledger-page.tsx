import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, BookOpen, CheckCircle2, Download, Printer } from 'lucide-react';
import type { AccountType, GeneralLedgerAccountDto } from '@nfos/shared';
import { useGeneralLedger } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { EmptyState } from '@/components/empty-state.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { StatementModeProvider } from '@/components/statements';
import {
  LedgerFooter,
  LedgerPageHeader,
  LedgerSummary,
  LedgerTable,
  ledgerCsv,
} from '@/components/ledger';
import { ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from '@/lib/account-type.js';
import { formatMoney } from '@/lib/format-money.js';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * The General Ledger (FR-52) — every account, every posting, one period.
 *
 * ── Why this screen exists ─────────────────────────────────────────────
 *
 * The per-account ledger answers "how did THIS account get here". This one
 * answers the question a bookkeeper actually asks at period end: "show me
 * the whole period". It is also the page that makes the drill path
 * navigable in both directions — a reader who arrives from a statement
 * figure can walk out through any account, and a reader who starts here
 * can reach any entry and, from the entry, whatever business action
 * produced it.
 *
 * ── The cross-foot, and why it is not a decoration ─────────────────────
 *
 * Every entry balances by itself (BR-01), so any whole set of them does.
 * That makes the period's total debits and total credits an assertion with
 * real content: if they differ, a line was written to the ledger outside
 * the application. The backend computes both totals and the verdict; this
 * page shows them and never re-adds a column.
 *
 * A FILTERED general ledger is a different claim, and the backend says so
 * in its own verdict rather than reporting a false alarm: with only some
 * accounts in view, one side of some entries is missing by construction
 * and the two totals are not expected to agree.
 *
 * ── Mode ───────────────────────────────────────────────────────────────
 *
 * Accounting vocabulary unconditionally, and Accounting mode only. "General
 * ledger", "debit" and "credit" are all Tier 1 (§13.3) and a general ledger
 * without its two columns is not a general ledger — §2.1's resolution is to
 * hide the surface from Simple mode rather than paraphrase it, exactly as
 * for the Trial Balance.
 */

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading General Ledger">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function GeneralLedgerPage() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [type, setType] = useState<AccountType | ''>('');
  const [search, setSearch] = useState('');

  const {
    data: report,
    isLoading,
    isError,
    error,
  } = useGeneralLedger({ startDate, endDate, ...(type ? { type } : {}) });

  /**
   * Search narrows which accounts are LISTED and nothing else. The totals
   * and the cross-foot verdict stay the report's own, for the whole period
   * — the same rule the Trial Balance follows, and for the same reason: a
   * total that shrank with the list would tell a reader the period changed
   * when only their search box did. When a search is active the page says
   * so, so a partial view is never mistaken for the whole ledger.
   */
  const visibleAccounts = useMemo<GeneralLedgerAccountDto[]>(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    if (!q) return report.accounts;
    return report.accounts.filter(
      (account) =>
        account.accountName.toLowerCase().includes(q) ||
        account.accountCode.toLowerCase().includes(q),
    );
  }, [report, search]);

  const filtered = Boolean(report) && visibleAccounts.length !== report!.accounts.length;

  /**
   * FR-53 for the whole period. Every account's opening balance, running
   * balances and closing balance go into one file, with the account named
   * on every row — an export of a general ledger whose rows cannot be told
   * apart by account is not a general ledger.
   */
  function handleExport() {
    if (!report) return;
    const csv = ledgerCsv(visibleAccounts, {
      showAccountCodes: true,
      includeAccountColumn: true,
      notes: [
        `General Ledger, ${report.periodStart.slice(0, 10)} to ${report.periodEnd.slice(0, 10)}.`,
        report.crossFootVerdict,
        ...(filtered
          ? [
              `Filtered — ${visibleAccounts.length} of ${report.accounts.length} accounts are ` +
                'listed above. The period totals quoted in the note above are the report’s own ' +
                'totals for all of them and do not change when the list is filtered, so the ' +
                'listed rows will not add up to them.',
            ]
          : []),
      ],
    });
    downloadCsv(
      `general-ledger-${report.periodStart.slice(0, 10)}-to-${report.periodEnd.slice(0, 10)}.csv`,
      csv.headers,
      csv.rows,
    );
  }

  return (
    <StatementModeProvider mode="ACCOUNTING">
      <div className="statement-page space-y-6 p-6 print:p-0">
        <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
          <Link to="/reports">
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Back to Reports
          </Link>
        </Button>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 print:hidden">
          <div className="space-y-1.5">
            <Label htmlFor="general-ledger-start">From</Label>
            <Input
              id="general-ledger-start"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="general-ledger-end">To</Label>
            <Input
              id="general-ledger-end"
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="general-ledger-type">Type</Label>
            <Select
              id="general-ledger-type"
              value={type}
              onChange={(event) => setType(event.target.value as AccountType | '')}
            >
              <option value="">All types</option>
              {ACCOUNT_TYPES.map((accountType) => (
                <option key={accountType} value={accountType}>
                  {ACCOUNT_TYPE_LABEL[accountType]}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="general-ledger-search">Search</Label>
            <Input
              id="general-ledger-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name or code…"
            />
          </div>
        </div>

        <QueryBoundary
          isLoading={isLoading}
          isError={isError}
          error={error}
          loadingFallback={<ReportSkeleton />}
        >
          {report && (
            <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
              <LedgerPageHeader
                header={report.header}
                subtitle={
                  `${report.accounts.length} accounts, ${report.accountsWithActivity} of them ` +
                  'with postings in this period.'
                }
                actions={
                  <>
                    <Badge variant={report.crossFootAgrees ? 'success' : 'destructive'}>
                      {report.crossFootAgrees ? 'Cross-foots' : 'Does not cross-foot'}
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

              {/* No `LedgerSummary` at this level, deliberately: "opening
                  balance" and "closing balance" are properties of ONE
                  account, and a whole chart has neither. What the period
                  does have is its two column totals, and they belong with
                  the verdict that judges them. */}
              <CrossFootNote
                agrees={report.crossFootAgrees}
                verdict={report.crossFootVerdict}
                totalDebits={report.totalDebits}
                totalCredits={report.totalCredits}
              />

              {filtered && (
                <p className="text-sm text-muted-foreground">
                  Showing {visibleAccounts.length} of {report.accounts.length} accounts. The period
                  totals above are the report’s own, for all of them, and do not change when this
                  list is filtered.
                </p>
              )}

              {report.accounts.length === 0 ? (
                <EmptyState
                  icon={BookOpen}
                  title="Nothing was posted in this period"
                  description="No account carried a balance into these dates or was posted to between them. Widen the period to see more."
                />
              ) : visibleAccounts.length === 0 ? (
                <EmptyState
                  icon={BookOpen}
                  title="No accounts match this search"
                  description="Try clearing the search or looking for a different name."
                />
              ) : (
                <div className="space-y-8">
                  {visibleAccounts.map((account) => (
                    <AccountSection key={account.accountId} account={account} />
                  ))}
                </div>
              )}

              <LedgerFooter header={report.header} />
            </div>
          )}
        </QueryBoundary>
      </div>
    </StatementModeProvider>
  );
}

function CrossFootNote({
  agrees,
  verdict,
  totalDebits,
  totalCredits,
}: {
  agrees: boolean;
  verdict: string;
  totalDebits: string;
  totalCredits: string;
}) {
  const Icon = agrees ? CheckCircle2 : AlertTriangle;
  return (
    <div
      role={agrees ? undefined : 'alert'}
      className={`flex gap-3 rounded-lg border p-4 text-sm ${
        agrees
          ? 'border-border bg-card text-muted-foreground'
          : 'border-destructive bg-destructive-surface text-destructive-foreground'
      }`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        {/* D6/C-02: the state is a word as well as a colour and an icon. */}
        <p className="font-medium text-foreground">
          Postings this period: {formatMoney(totalDebits)} debit against {formatMoney(totalCredits)}{' '}
          credit
        </p>
        <p>{verdict}</p>
      </div>
    </div>
  );
}

/**
 * One account's section. Collapsible, and open by default — a general
 * ledger that hid its entries behind a click would be a chart of accounts
 * with extra steps, but a reader hunting one account down a long period
 * needs to be able to fold the rest away.
 */
function AccountSection({ account }: { account: GeneralLedgerAccountDto }) {
  return (
    <details open className="group">
      <summary className="cursor-pointer list-none">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
          <h2 className="text-base font-semibold text-foreground">
            <Link
              to={`/chart-of-accounts/${account.accountCode}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              {account.accountCode} {account.accountName}
            </Link>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{ACCOUNT_TYPE_LABEL[account.accountType]}</Badge>
            {!account.reconciles && <Badge variant="destructive">Does not reconcile</Badge>}
          </div>
        </div>
      </summary>

      <div className="space-y-4 pt-4">
        <LedgerSummary
          openingBalance={account.openingBalance}
          totalDebits={account.totalDebits}
          totalCredits={account.totalCredits}
          closingBalance={account.closingBalance}
        />
        <LedgerTable
          caption={
            `${account.accountCode} ${account.accountName} — every entry in this period, with ` +
            'the balance after each'
          }
          summary={
            'The first row is the balance this account carried into the period; the last row is ' +
            'the two column totals and the closing balance.'
          }
          openingBalance={account.openingBalance}
          openingLabel="Opening balance"
          lines={account.lines}
          closingBalance={account.closingBalance}
          closingLabel="Movements this period, and the closing balance"
          totalDebits={account.totalDebits}
          totalCredits={account.totalCredits}
        />
      </div>
    </details>
  );
}
