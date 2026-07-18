import { Gauge } from 'lucide-react';
import type { RunwayDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * Runway widget (Architecture CF-02) — liquid balance divided by trailing
 * average monthly expense, exactly as Financial Calculation Service
 * computed it. `runwayMonths: null` means "no expense history yet," never
 * a manufactured number — rendered as an explicit, honest message rather
 * than a blank or a zero.
 */
export function RunwayWidget({ runway }: { runway: RunwayDto }) {
  return (
    <section aria-labelledby="runway-heading" className="space-y-4">
      <h2 id="runway-heading" className="text-lg font-semibold text-foreground">
        Runway
      </h2>
      {runway.runwayMonths === null ? (
        <StatCard label="Runway" value="Not enough history yet" icon={Gauge} />
      ) : (
        <StatCard
          label="Runway"
          value={`${runway.runwayMonths} months`}
          icon={Gauge}
          trend={{
            direction: 'flat',
            label: `${formatMoney(runway.avgMonthlyExpense)} avg. monthly spend`,
          }}
        />
      )}
    </section>
  );
}
