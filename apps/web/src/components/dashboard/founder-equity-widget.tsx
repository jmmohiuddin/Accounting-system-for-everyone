import { Users } from 'lucide-react';
import type { FounderProfileDto } from '@nfos/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { EmptyState } from '@/components/empty-state.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * Founder Equity widget — "My Capital" / "My Profit" per founder
 * (Architecture UX-02 plain language; SEC-01 exactly two founders, shown
 * side by side, never ranked or compared as if one "leads"). Every figure
 * is Balance Engine's own computed Capital/Profit Share/Total Equity —
 * nothing here adds, subtracts, or rounds anything.
 */
export function FounderEquityWidget({ founders }: { founders: FounderProfileDto[] }) {
  return (
    <section aria-labelledby="founder-equity-heading" className="space-y-4">
      <h2 id="founder-equity-heading" className="text-lg font-semibold text-foreground">
        Founder Equity
      </h2>
      {founders.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No founder equity yet"
          description="Equity appears once a founder makes their first capital contribution."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {founders.map((founder) => (
            <Card key={founder.founderId}>
              <CardHeader>
                <CardTitle className="text-base">{founder.founderName}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <dl className="space-y-2">
                  <div className="flex items-center justify-between">
                    <dt className="text-sm text-muted-foreground">My Capital</dt>
                    <dd className="tabular-nums text-sm font-medium text-foreground">
                      {formatMoney(founder.capitalBalance)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-sm text-muted-foreground">My Profit</dt>
                    <dd className="tabular-nums text-sm font-medium text-foreground">
                      {formatMoney(founder.profitShareBalance)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <dt className="text-sm font-medium text-foreground">What I Actually Own</dt>
                    <dd className="tabular-nums text-sm font-semibold text-foreground">
                      {formatMoney(founder.totalEquity)}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
