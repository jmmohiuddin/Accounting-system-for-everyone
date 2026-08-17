import type { ReactNode } from 'react';
import type { StatementTieOutDto } from '@nfos/shared';
import { cn } from '@/lib/utils';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import {
  formatPeriodLong,
  formatStatementDateLong,
  formatStatementTimestamp,
  presentStatementFigure,
} from './statement-format.js';
import type { StatementHeaderView } from './statement-header.js';
import { useStatementMode } from './statement-mode.js';
import './statement-print.css';

/**
 * The chrome every financial statement carries: the header that states its
 * basis and its date (INV-18), the footer that states when it was
 * generated (§7.2, P-03), and the cross-statement assertions written out in
 * words rather than left for the reader to add up.
 */

/** The as-at or period sentence, in the header of every statement, always
 * (INV-18). Long-form dates, because this is prose (§7.3). */
export function describeStatementDate(header: StatementHeaderView): string {
  if (header.periodStart && header.periodEnd) {
    return `For the period ${formatPeriodLong(header.periodStart, header.periodEnd)}`;
  }
  if (header.asOf) {
    return `As at ${formatStatementDateLong(header.asOf)}`;
  }
  // A report that covers everything since inception has no as-at date to
  // state, and inventing one would be a claim about coverage the endpoint
  // does not make. It states its coverage in words instead.
  if (header.coverage) return header.coverage;
  return 'Date not stated';
}

/** The comparative's own date sentence, where one was requested. */
export function describeComparativeDate(header: StatementHeaderView): string | null {
  if (header.comparativePeriodStart && header.comparativePeriodEnd) {
    return `Compared with ${formatPeriodLong(
      header.comparativePeriodStart,
      header.comparativePeriodEnd,
    )}`;
  }
  if (header.comparativeAsOf) {
    return `Compared with ${formatStatementDateLong(header.comparativeAsOf)}`;
  }
  return null;
}

export function StatementPageHeader({
  header,
  title,
  actions,
}: {
  header: StatementHeaderView;
  /** The statement's name in the reader's vocabulary. Pass it in rather
   * than reading `header.title`, so a Simple-mode reader gets "What you own
   * & owe" and an Accounting-mode reader gets "Balance Sheet" — the same
   * statement, the same figures, a different word (D4). */
  title: string;
  actions?: ReactNode;
}) {
  const { mode, labelFor } = useStatementMode();
  const basis = labelFor(header.basis === 'ACCRUAL' ? 'ACCRUAL_BASIS' : 'CASH_BASIS');
  const comparative = describeComparativeDate(header);
  // V-01: the note is prose, and "accrual" is Tier 1. Where a report ships
  // a Simple wording, a Simple reader gets it.
  const basisNote =
    mode === 'SIMPLE' && header.simpleBasisNote ? header.simpleBasisNote : header.basisNote;

  return (
    <header className="statement-block space-y-2">
      {/* P-02: the light logo variant, the report title, the date and the
          basis — printed only; on screen the App Shell already carries the
          mark and a second one would be the "two loud elements" §3.2
          forbids. */}
      <div className="hidden border-b border-black pb-3 print:block">
        <BrandLogo variant="full" className="h-8 w-auto" />
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
          {/* INV-18: basis and date, on every statement, always. */}
          <p className="mt-1 text-sm text-muted-foreground">
            {describeStatementDate(header)} · {basis}
          </p>
          {comparative ? <p className="text-sm text-muted-foreground">{comparative}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-2 print:hidden">{actions}</div> : null}
      </div>

      <p className="max-w-[720px] text-xs text-muted-foreground">{basisNote}</p>
    </header>
  );
}

export function StatementFooter({ header }: { header: StatementHeaderView }) {
  return (
    <footer className="statement-block space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
      {/* §7.2 / P-03: the generation timestamp, with its timezone. */}
      <p>Generated {formatStatementTimestamp(header.generatedAt)}.</p>
      <p>Confidential — founders only.</p>
    </footer>
  );
}

/**
 * A cross-statement assertion, stated IN WORDS (§7.2).
 *
 * "৳ 21,15,465.00 = ৳ 7,73,367.00 + ৳ 13,42,098.00" — the reader is never
 * asked to add three totals themselves to check that the report is sound.
 * The figures are the API's `display` strings; joining them with "=" and
 * "+" is sentence construction, not arithmetic.
 *
 * C-01 and D6 both apply: a disagreement is stated in words and marked with
 * `--destructive` (C-03, the one place alarm is proportionate), and an
 * agreement is not painted green — it simply says it agrees.
 */
export function StatementAssertion({
  heading,
  left,
  right,
  verdict,
  agrees,
  className,
}: {
  heading: string;
  left: { label: string; display: string };
  /** One term for a simple two-sided tie-out, or several joined with "+"
   * for the accounting equation. */
  right: Array<{ label: string; display: string }>;
  verdict: string;
  agrees: boolean;
  className?: string;
}) {
  const equation = [
    presentStatementFigure(left.display),
    '=',
    right.map((term) => presentStatementFigure(term.display)).join(' + '),
  ].join(' ');

  const inWords = `${left.label} equals ${right.map((term) => term.label).join(' plus ')}.`;

  return (
    <section
      className={cn(
        'statement-block space-y-1.5 rounded-lg border p-4',
        agrees ? 'border-border' : 'border-destructive',
        className,
      )}
      aria-label={heading}
    >
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {heading}
      </h2>
      <p className="text-base font-semibold tabular-nums text-foreground">{equation}</p>
      <p className="text-sm text-foreground">{inWords}</p>
      {/* The backend writes the verdict; showing it verbatim is what stops
          the screen and the engine disagreeing about whether a statement
          ties out. */}
      <p className={cn('text-sm', agrees ? 'text-muted-foreground' : 'text-destructive')}>
        {verdict}
      </p>
    </section>
  );
}

/** The two-sided form, straight from a `StatementTieOutDto`. */
export function StatementTieOut({
  tieOut,
  className,
}: {
  tieOut: StatementTieOutDto;
  className?: string;
}) {
  return (
    <StatementAssertion
      heading={tieOut.label}
      left={{ label: tieOut.leftLabel, display: tieOut.left.display }}
      right={[{ label: tieOut.rightLabel, display: tieOut.right.display }]}
      verdict={tieOut.verdict}
      agrees={tieOut.agrees}
      {...(className ? { className } : {})}
    />
  );
}

/**
 * A note the backend wrote — `cogsNote`, `incomeTaxNote`, the loan-split
 * limitation, the retained-earnings notes. Rendered verbatim and never
 * summarised: each one exists because an empty section or an unexplained
 * zero would read as missing data rather than as the absence of a thing.
 */
export function StatementNote({
  title,
  children,
  className,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('statement-block rounded-lg border border-border p-4', className)}>
      {title ? <h2 className="text-sm font-semibold text-foreground">{title}</h2> : null}
      <div className="mt-1 max-w-[720px] space-y-2 text-sm text-muted-foreground">{children}</div>
    </section>
  );
}
