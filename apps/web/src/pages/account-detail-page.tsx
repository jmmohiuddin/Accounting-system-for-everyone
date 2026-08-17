import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Columns2, Download, Info } from 'lucide-react';
import type { AccountLedgerDto, AccountSummaryDto } from '@nfos/shared';
import { useAccount, useAccountLedger, useFounder, useTrialBalance } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { StatCard } from '@/components/stat-card.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { TabPanel, Tabs } from '@/components/ui/tabs.js';
import { StatementModeProvider } from '@/components/statements';
import {
  LedgerFooter,
  LedgerReconciliationNote,
  LedgerSummary,
  LedgerTable,
  TAccount,
  ledgerCsv,
} from '@/components/ledger';
import { formatMoney } from '@/lib/format-money.js';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';
import {
  ACCOUNT_TYPE_LABEL,
  EQUITY_SUBTYPE_LABEL,
  accountTypeBadgeVariant,
} from '@/lib/account-type.js';
import { AccountStatusBadge } from '@/components/chart-of-accounts/status-badge.js';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading account">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

const ZERO = '0.00';

type DetailTab = 'overview' | 'ledger' | 't-account';

/**
 * One account, three ways of looking at it.
 *
 * ── What changed, and why ──────────────────────────────────────────────
 *
 * This page used to be two stat cards lifted out of the Trial Balance and
 * a link to a filtered entry list. That made it the point where report
 * drill-through stopped: every statement figure links here (see
 * `statement-table.tsx`'s `drillTo`), and what a reader arrived at could
 * tell them what the account's balance is but nothing about how it got
 * there — no opening balance, no running balance, no counter-account.
 *
 * The two ledger views (FR-50, FR-51) close that. The drill path is now
 * whole: a figure on a statement → this account's ledger → the entry that
 * moved it → the business action that produced the entry (FR-46's
 * `sourceType`/`sourceId`, carried on every ledger row).
 *
 * ── Why the tab content loads lazily ───────────────────────────────────
 *
 * A `TabPanel` is always in the DOM — hidden rather than unmounted, which
 * is what keeps `aria-controls` pointing at something real — but its
 * CONTENT is mounted only for the tab in view. A ledger is the most
 * expensive read on this screen and a good share of visits here are not
 * about it; fetching a period of postings for a reader who came to check a
 * code would be a cost paid on every visit for the benefit of some.
 *
 * ── Mode ───────────────────────────────────────────────────────────────
 *
 * Accounting vocabulary, unconditionally — the same resolution §2.1 gives
 * the Trial Balance. "Ledger" and "T-account" are both Tier 1 terms
 * (§13.3), this page already leads with the account code that DD-01 keeps
 * out of Simple mode, and the Simple-mode sidebar builds no link to the
 * Chart of Accounts at all. Wrapping the page in an explicit
 * `StatementModeProvider` also means the account codes on the ledger's
 * counter-account column are shown deliberately, not by whatever default a
 * missing provider would have supplied.
 */
export function AccountDetailPage() {
  const { code } = useParams<{ code: string }>();
  const { data: account, isLoading, isError, error } = useAccount(code);
  const { data: founder } = useFounder(account?.founderId ?? undefined);
  const trialBalance = useTrialBalance();
  const [tab, setTab] = useState<DetailTab>('overview');

  const balanceLine = trialBalance.data?.lines.find((line) => line.accountCode === code);

  return (
    <StatementModeProvider mode="ACCOUNTING">
      <div className="space-y-6 p-6">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/chart-of-accounts">
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Back to Chart of Accounts
          </Link>
        </Button>

        <QueryBoundary
          isLoading={isLoading}
          isError={isError}
          error={error}
          loadingFallback={<DetailSkeleton />}
        >
          {account && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl font-semibold text-foreground">{account.name}</h1>
                    <AccountStatusBadge archivedAt={account.archivedAt} />
                  </div>
                  <p className="mt-1 font-mono text-sm text-muted-foreground">{account.code}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild variant="outline" size="sm">
                    <Link to="/reports/general-ledger">General Ledger</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/journal?accountId=${account.id}`}>View in Journal</Link>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={accountTypeBadgeVariant(account.type)}>
                  {ACCOUNT_TYPE_LABEL[account.type]}
                </Badge>
                {account.equitySubtype && (
                  <Badge variant="outline">{EQUITY_SUBTYPE_LABEL[account.equitySubtype]}</Badge>
                )}
                {founder && <Badge variant="outline">{founder.name}</Badge>}
              </div>

              <Tabs
                label="Account views"
                value={tab}
                onValueChange={(value) => setTab(value as DetailTab)}
                items={[
                  { value: 'overview', label: 'Overview', icon: Info },
                  { value: 'ledger', label: 'Ledger', icon: BookOpen },
                  { value: 't-account', label: 'T-account', icon: Columns2 },
                ]}
              >
                <TabPanel value="overview">
                  {tab === 'overview' && (
                    <QueryBoundary
                      isLoading={trialBalance.isLoading}
                      isError={trialBalance.isError}
                      error={trialBalance.error}
                    >
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <StatCard
                          label="Debit Balance"
                          value={
                            balanceLine && balanceLine.debitBalance !== ZERO
                              ? formatMoney(balanceLine.debitBalance)
                              : formatMoney(ZERO)
                          }
                        />
                        <StatCard
                          label="Credit Balance"
                          value={
                            balanceLine && balanceLine.creditBalance !== ZERO
                              ? formatMoney(balanceLine.creditBalance)
                              : formatMoney(ZERO)
                          }
                        />
                      </div>
                    </QueryBoundary>
                  )}
                </TabPanel>

                <TabPanel value="ledger">
                  {tab === 'ledger' && <AccountLedgerPanel account={account} view="ledger" />}
                </TabPanel>

                <TabPanel value="t-account">
                  {tab === 't-account' && <AccountLedgerPanel account={account} view="t-account" />}
                </TabPanel>
              </Tabs>
            </div>
          )}
        </QueryBoundary>
      </div>
    </StatementModeProvider>
  );
}

/**
 * The two ledger views share one query and one period, deliberately: the
 * T-account and the running-balance table are the same period of the same
 * account drawn two ways, and letting each own its own dates would let a
 * reader put two different months side by side and read them as one.
 */
function AccountLedgerPanel({
  account,
  view,
}: {
  account: AccountSummaryDto;
  view: 'ledger' | 't-account';
}) {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const { data, isLoading, isError, error } = useAccountLedger(account.id, { startDate, endDate });

  const fieldPrefix = `account-${view}`;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor={`${fieldPrefix}-start`}>From</Label>
          <Input
            id={`${fieldPrefix}-start`}
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${fieldPrefix}-end`}>To</Label>
          <Input
            id={`${fieldPrefix}-end`}
            type="date"
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={
          <div className="space-y-2" role="status" aria-label="Loading ledger">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-64 w-full" />
          </div>
        }
      >
        {data &&
          (view === 'ledger' ? <LedgerView report={data} /> : <TAccountView report={data} />)}
      </QueryBoundary>
    </div>
  );
}

function LedgerView({ report }: { report: AccountLedgerDto }) {
  /**
   * FR-53 in a file, not only on a screen.
   *
   * The opening balance, the running-balance column and the closing
   * balance all go into the file — an export without them is a filtered
   * journal, not a ledger. The reconciliation verdict rides along as a
   * note, because it is the one thing that tells a reader working offline
   * whether the figures they are about to use hold together.
   */
  function handleExport() {
    const csv = ledgerCsv([report], {
      showAccountCodes: true,
      notes: [
        `${report.accountCode} ${report.accountName}, ` +
          `${report.periodStart.slice(0, 10)} to ${report.periodEnd.slice(0, 10)}.`,
        report.reconciliation.verdict,
        report.tAccount.verdict,
      ],
    });
    downloadCsv(
      `ledger-${report.accountCode}-${report.periodStart.slice(0, 10)}-to-` +
        `${report.periodEnd.slice(0, 10)}.csv`,
      csv.headers,
      csv.rows,
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        <Button variant="outline" size="sm" onClick={handleExport}>
          <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Export CSV
        </Button>
      </div>

      <LedgerSummary
        openingBalance={report.openingBalance}
        totalDebits={report.totalDebits}
        totalCredits={report.totalCredits}
        closingBalance={report.closingBalance}
      />

      <LedgerTable
        caption={
          `${report.accountCode} ${report.accountName} — every entry in this period, with the ` +
          'balance after each'
        }
        summary={
          'The first row is the balance this account carried into the period. Each row after it ' +
          'is one posting, with the account on the other side of that entry and the balance ' +
          'immediately after it. The last row is the two column totals and the closing balance.'
        }
        openingBalance={report.openingBalance}
        openingLabel="Opening balance"
        lines={report.lines}
        closingBalance={report.closingBalance}
        closingLabel="Movements this period, and the closing balance"
        totalDebits={report.totalDebits}
        totalCredits={report.totalCredits}
      />

      <LedgerReconciliationNote reconciliation={report.reconciliation} />
      <LedgerFooter header={report.header} />
    </div>
  );
}

function TAccountView({ report }: { report: AccountLedgerDto }) {
  return (
    <div className="space-y-4">
      <LedgerSummary
        openingBalance={report.openingBalance}
        totalDebits={report.totalDebits}
        totalCredits={report.totalCredits}
        closingBalance={report.closingBalance}
      />
      <div className="rounded-lg border border-border bg-card p-4 sm:p-6">
        <TAccount tAccount={report.tAccount} />
      </div>
      <LedgerReconciliationNote reconciliation={report.reconciliation} />
      <LedgerFooter header={report.header} />
    </div>
  );
}
