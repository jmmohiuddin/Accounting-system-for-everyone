import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  BookOpenText,
  Gauge,
  Percent,
  PiggyBank,
  Scale,
  TrendingUp,
  UserCircle,
} from 'lucide-react';
import { useFounders } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { ReportCard } from '@/components/report-card.js';
import { isAccountingOnlyRoute, useTerm } from '@/mode';

const TRIAL_BALANCE_ROUTE = '/reports/trial-balance';
const GENERAL_LEDGER_ROUTE = '/reports/general-ledger';

function ReportsSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Loading Reports"
    >
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-32 w-full" />
      ))}
    </div>
  );
}

/**
 * Read-only report listing (Architecture §26). Every report card below
 * leads to a page that renders exactly what the backend's Report Service
 * computed -- React never sums, nets, or derives a figure of its own.
 */
export function ReportsPage() {
  const navigate = useNavigate();
  const { data: founders, isLoading, isError, error } = useFounders();
  const { t, mode } = useTerm();
  // V-01a: navigation is part of the interface, and a card on the Reports
  // index is navigation. The same predicate the route gate uses, from the
  // same list, so the card and the gate cannot disagree about which
  // destinations these are.
  const showTrialBalance = !(mode === 'SIMPLE' && isAccountingOnlyRoute(TRIAL_BALANCE_ROUTE));
  const showGeneralLedger = !(mode === 'SIMPLE' && isAccountingOnlyRoute(GENERAL_LEDGER_ROUTE));

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Reports</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Read-only financial reports, computed entirely by the backend.
        </p>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ReportsSkeleton />}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {/* The Trial Balance is the one report §2.1 resolves by HIDING
              the surface in Simple mode rather than paraphrasing it: its
              name and both its columns are Tier 1 terms, and a trial
              balance without debit and credit columns is not a trial
              balance. Offering a Simple-mode reader a card reading "Check
              everything adds up" and landing them on Trial Balance / Debit
              / Credit is the same V-01 failure as a sidebar link would be,
              so the card is ABSENT in Simple mode, not renamed — and the
              answer comes from `ACCOUNTING_ONLY_ROUTES` so this
              page and any route-level gate cannot disagree.

              What a Simple-mode reader loses is nothing they had: the
              question "does it all still add up?" is answered in words on
              the Balance Sheet, whose accounting-equation assertion says so
              in a sentence. */}
          {showTrialBalance && (
            <ReportCard
              icon={Scale}
              title={t('trialBalance')}
              description="Every account's live debit/credit balance, as of now."
              onAction={() => navigate(TRIAL_BALANCE_ROUTE)}
            />
          )}
          {/* Title is a literal rather than `t(...)`: the card is absent in
              Simple mode, so there is no Simple wording for it to carry. */}
          {showGeneralLedger && (
            <ReportCard
              icon={BookOpenText}
              title="General Ledger"
              description="Every account's entries for a period, each with the balance after it."
              onAction={() => navigate(GENERAL_LEDGER_ROUTE)}
            />
          )}
          {/* Both modes. A ratio here never ships as a bare number -- it
              carries its formula, its inputs, what it says and what it does
              NOT say -- which is what makes it readable by an owner rather
              than only by an accountant. */}
          <ReportCard
            icon={Gauge}
            title={mode === 'SIMPLE' ? 'How the business is doing' : 'Financial Ratios'}
            description="Eleven measures, each with what it says and what it does not say."
            onAction={() => navigate('/reports/ratios')}
          />
          {/* The four primary statements (M16, and the cash flow at FR-154).
              Same route in both modes (M-05); only the card's name and
              sentence change. */}
          <ReportCard
            icon={Scale}
            title={t('balanceSheet')}
            description="What you own, what you owe and what is left, as at any date."
            onAction={() => navigate('/reports/balance-sheet')}
          />
          <ReportCard
            icon={TrendingUp}
            title={t('incomeStatement')}
            description="Sales, what those sales cost, running costs and the profit, for any period."
            onAction={() => navigate('/reports/income-statement')}
          />
          <ReportCard
            icon={PiggyBank}
            title={t('retainedEarningsStatement')}
            description="How this period's profit became part of your share of the business."
            onAction={() => navigate('/reports/retained-earnings')}
          />
          <ReportCard
            icon={ArrowLeftRight}
            title={t('cashFlowStatement')}
            description="Where the money came from and where it went, for any period — and why that differs from the profit."
            onAction={() => navigate('/reports/cash-flow')}
          />
          {/* W-5: the Phase 1A "Profit & Loss" card used to sit here, beside
              the Income Statement — two entries answering the same question
              with different section structures, and one of them captioning
              net sales as "Total Revenue". `/reports/profit-and-loss` now
              redirects to the Income Statement, so nothing that linked to it
              is broken; see the note on `ProfitAndLossReportPage`. */}
          <ReportCard
            icon={Percent}
            title="VAT Summary"
            description="VAT collected for a chosen period, plus the current VAT Payable balance."
            onAction={() => navigate('/reports/vat-summary')}
          />
          {(founders ?? []).map((founder) => (
            <ReportCard
              key={founder.id}
              icon={UserCircle}
              title={`${founder.name} — Equity Statement`}
              description="Capital and profit-share entries with running balances."
              onAction={() => navigate(`/reports/founder-equity/${founder.id}`)}
            />
          ))}
        </div>
      </QueryBoundary>
    </div>
  );
}
