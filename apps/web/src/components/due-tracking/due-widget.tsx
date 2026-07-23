import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import type { AgingBucketDto, MoneyString } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';

export interface DueWidgetReport {
  companyTotalDue: MoneyString;
  overdueTotal: MoneyString;
  aging: AgingBucketDto[];
}

export interface DueWidgetProps {
  /** Heading text, and the `aria-labelledby` anchor — must be unique on
   * the page when both Client Due and Vendor Due widgets render
   * together on the Dashboard. */
  headingId: string;
  title: string;
  viewAllHref: string;
  viewAllLabel: string;
  totalLabel: string;
  icon?: LucideIcon;
  /** Shown as the Overdue stat's trend line only when something is
   * actually overdue — deliberately a caller-supplied string, since
   * Client Due's fixed BR-10 term and Vendor Due's founder-supplied due
   * date read differently in a sentence. */
  overdueTrendLabel?: string;
  report: DueWidgetReport;
}

/**
 * Dashboard widget shared between Client Due (§14.1) and Vendor Due
 * (§14.2) — founder decision 2026-07-23: "Dashboard widget" is
 * genuinely shared infrastructure. Purely presentational — every figure
 * comes from the caller's own `/client-due` or `/vendor-due` read
 * exactly as its Service computed it (DU-02/DU-05: always derived live,
 * never cached here either).
 */
export function DueWidget({
  headingId,
  title,
  viewAllHref,
  viewAllLabel,
  totalLabel,
  icon,
  overdueTrendLabel,
  report,
}: DueWidgetProps) {
  const hasOverdue = report.overdueTotal !== '0.00';

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id={headingId} className="text-lg font-semibold text-foreground">
          {title}
        </h2>
        <Link to={viewAllHref} className="text-sm text-muted-foreground hover:underline">
          {viewAllLabel}
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <StatCard label={totalLabel} value={formatMoney(report.companyTotalDue)} icon={icon} />
        <StatCard
          label="Overdue"
          value={formatMoney(report.overdueTotal)}
          trend={
            hasOverdue && overdueTrendLabel
              ? { direction: 'up', label: overdueTrendLabel, isPositive: false }
              : undefined
          }
        />
      </div>
      {report.aging.some((bucket) => bucket.amount !== '0.00') && (
        <div className="flex flex-wrap gap-4 text-sm">
          {report.aging
            .filter((bucket) => bucket.amount !== '0.00')
            .map((bucket) => (
              <div key={bucket.label} className="text-muted-foreground">
                <span className="font-medium text-foreground">{bucket.label}:</span>{' '}
                {formatMoney(bucket.amount)}
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
