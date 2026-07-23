import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import type { ClientDueReportDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * Client Due widget (Architecture §14.1, §28.1). Purely presentational —
 * every figure comes from `/client-due` exactly as ClientDueService
 * computed it (DU-02: always derived live, never cached here either).
 */
export function ClientDueWidget({ report }: { report: ClientDueReportDto }) {
  return (
    <section aria-labelledby="client-due-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="client-due-heading" className="text-lg font-semibold text-foreground">
          Client Due
        </h2>
        <Link to="/clients" className="text-sm text-muted-foreground hover:underline">
          View all clients
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total Client Due"
          value={formatMoney(report.companyTotalDue)}
          icon={Users}
        />
        <StatCard
          label="Overdue"
          value={formatMoney(report.overdueTotal)}
          trend={
            report.overdueTotal !== '0.00'
              ? { direction: 'up', label: 'Past 15-day terms (BR-10)', isPositive: false }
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
