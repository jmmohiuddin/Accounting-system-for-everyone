import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { LedgerHeaderDto, LedgerReconciliationDto } from '@nfos/shared';
import { formatMoney } from '@/lib/format-money.js';
import { formatPeriodLong, formatStatementTimestamp } from '@/components/statements';
import { cn } from '@/lib/utils';

/**
 * The furniture a ledger shares with the four statements: what it is, over
 * what period, on what basis, and when it was produced (TR-RPT-03 /
 * INV-18) — plus the one thing a statement has no equivalent of, the
 * reconciliation verdict.
 *
 * Written here rather than reusing `StatementPageHeader` because a ledger
 * is not one of the four statements and does not have their shape: no
 * comparative column, no "as at" variant, and a period that is not
 * optional. Borrowing the statement header would mean either widening its
 * kind to include something that is not a statement, or passing it a date
 * field that is permanently null.
 */

export interface LedgerPageHeaderProps {
  header: LedgerHeaderDto;
  /** Overrides `header.title` where the page has a better name for it. */
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function LedgerPageHeader({ header, title, subtitle, actions }: LedgerPageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-foreground">{title ?? header.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatPeriodLong(header.periodStart, header.periodEnd)}
        </p>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

/** P-03 / INV-18 — the basis and the moment this rendering was produced.
 * A ledger is a pure function of the journal, so two renderings differ only
 * by what was posted in between, which is exactly why the reader needs the
 * timestamp. */
export function LedgerFooter({ header }: { header: LedgerHeaderDto }) {
  return (
    <div className="space-y-1 border-t border-border pt-4 text-xs text-muted-foreground">
      <p>{header.basisNote}</p>
      <p>Produced {formatStatementTimestamp(header.generatedAt)}.</p>
    </div>
  );
}

export interface LedgerSummaryProps {
  openingBalance: string;
  totalDebits: string;
  totalCredits: string;
  closingBalance: string;
  className?: string;
}

/**
 * Opening, the two column totals, and closing — the four figures the
 * reconciliation is about, in the order it states them, so the sentence
 * underneath can be checked against the numbers above without hunting.
 */
export function LedgerSummary({
  openingBalance,
  totalDebits,
  totalCredits,
  closingBalance,
  className,
}: LedgerSummaryProps) {
  const figures = [
    { label: 'Opening balance', value: openingBalance },
    { label: 'Debits this period', value: totalDebits },
    { label: 'Credits this period', value: totalCredits },
    { label: 'Closing balance', value: closingBalance },
  ];

  return (
    <dl className={cn('grid grid-cols-2 gap-3 sm:grid-cols-4', className)}>
      {figures.map((figure) => (
        <div key={figure.label} className="rounded-lg border border-border bg-card p-3">
          <dt className="text-xs font-semibold text-muted-foreground">{figure.label}</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
            {formatMoney(figure.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * R-06, on screen.
 *
 * The closing balance was derived twice by different routes — rolled
 * forward through these lines, and derived independently from the journal
 * — and this states whether the two agreed, in the backend's own words.
 *
 * A failure is not styled as a footnote. If the two disagree, a posting
 * exists that this ledger did not list, and every running balance on the
 * screen above is suspect; the reader has to be told that before they act
 * on any of it.
 */
export function LedgerReconciliationNote({
  reconciliation,
  className,
}: {
  reconciliation: LedgerReconciliationDto;
  className?: string;
}) {
  const Icon = reconciliation.reconciles ? CheckCircle2 : AlertTriangle;
  return (
    <div
      role={reconciliation.reconciles ? undefined : 'alert'}
      className={cn(
        'flex gap-3 rounded-lg border p-4 text-sm',
        reconciliation.reconciles
          ? 'border-border bg-card text-muted-foreground'
          : 'border-destructive bg-destructive-surface text-destructive-foreground',
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        {/* D6/C-02: the state is a word as well as a colour and an icon. */}
        <p className="font-medium text-foreground">
          {reconciliation.reconciles
            ? 'Opening plus movements equals closing'
            : 'This ledger does not reconcile'}
        </p>
        <p>{reconciliation.verdict}</p>
      </div>
    </div>
  );
}
