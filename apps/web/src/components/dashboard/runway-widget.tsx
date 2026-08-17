import { Gauge } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { RunwayDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney, formatRatio } from '@/lib/format-money.js';

/**
 * Runway widget (Architecture CF-02) — liquid balance divided by trailing
 * average monthly expense, exactly as Financial Calculation Service
 * computed it. This widget divides nothing (A6).
 *
 * ── One figure, one string ─────────────────────────────────────────────
 *
 * `runwayMonths` is rendered in two places: here, and in the learning
 * layer's term tooltip (`components/learning/term-figure.ts`). They were
 * producing the string differently — the tooltip through `formatRatio`,
 * this card by interpolating the raw field into a template. Today they
 * happen to agree, because `toRunwayDto` rounds to one decimal before the
 * field leaves the server, so this is a latent divergence rather than a
 * visible one. It is still worth closing: N-06 wants the single decimal
 * guaranteed where the figure is rendered, not inherited from whatever the
 * mapper currently does. Both paths go through `formatRatio` now.
 *
 * ── The null branch is deliberately NOT "not meaningful" ───────────────
 *
 * `runwayMonths: null` means there is no expense history to divide by. The
 * tooltip renders `NOT_MEANINGFUL` there and is right to — a figure inside
 * a two-sentence definition has no room to explain itself. A widget does,
 * and §11.3's honest-empty rule asks for the fuller answer: say it cannot
 * be computed AND say when it will be. §11.3 cites this widget by name as
 * the product's existing example of getting that right, so the copy is
 * kept and extended rather than replaced with the shorter phrase.
 */
export function RunwayWidget({ runway }: { runway: RunwayDto }) {
  return (
    <section aria-labelledby="runway-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="runway-heading" className="text-lg font-semibold text-foreground">
          Runway
        </h2>
        {/* FR-178: the figure has to lead somewhere. Runway is money you
            can spend divided by what you have been spending, so the record
            of that spending is the evidence behind it. */}
        <Link
          to="/office-expenses"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          See what you&apos;ve been spending
        </Link>
      </div>
      {runway.runwayMonths === null ? (
        <StatCard
          label="Runway"
          value="Not enough history yet"
          icon={Gauge}
          trend={{
            direction: 'flat',
            label:
              'Once there are a few months of spending to average, this will show how long your money lasts.',
          }}
        />
      ) : (
        <StatCard
          label="Runway"
          value={`${formatRatio(runway.runwayMonths)} months`}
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
