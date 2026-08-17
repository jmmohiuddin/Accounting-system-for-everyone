import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import type { AttentionItemDto, NeedsAttentionDto } from '@nfos/shared';
import { Badge } from '@/components/ui/badge.js';
import { formatMoney } from '@/lib/format-money.js';
import { cn } from '@/lib/utils';

/**
 * "What needs your attention" (FR-176) — the first thing on the home
 * screen, and the only place in the product that volunteers bad news.
 *
 * ── Entirely a view (principle A6, Architecture DW-02) ──────────────────
 *
 * Every sentence, every count, every total and the ORDER of the list were
 * decided by `/dashboard/attention`. This component filters nothing, sorts
 * nothing and computes nothing — it does not even decide which item is the
 * most urgent, because that is a judgement about the business and two
 * screens making it separately could disagree. It formats one money string
 * and renders a route the server chose.
 *
 * ── C-01: urgency is signalled, figures are not coloured ────────────────
 *
 * The rule is that a financial figure is never coloured by its sign —
 * profit is not green, a loss is not red, because a loss is a fact rather
 * than an error. That rule is about *numbers*. A panel whose whole job is
 * to say "this one first" is allowed to signal urgency, so the CRITICAL
 * badge and the left border carry colour. The amount inside the row does
 * not: it renders in the same ink as every other figure in the product,
 * whatever it says. D6 is honoured too — the badge's word ("Urgent") and
 * the item's own sentence carry the meaning, so nothing is lost to a reader
 * who cannot see the colour or who printed the page.
 *
 * ── Why the empty state is not "nothing to show" ────────────────────────
 *
 * An empty panel is ambiguous: it could mean everything is fine, or it
 * could mean the panel is broken. The clean state says which, and it names
 * what was checked, because a reassurance that does not say what it covers
 * is a reassurance that will be believed too far.
 *
 * ── V-01 ────────────────────────────────────────────────────────────────
 *
 * The dashboard is a Simple-mode surface. No copy in this file, and no
 * copy the server sends into it, may use a Tier 1 term. The server wording
 * is written for this panel for exactly that reason: the Verification
 * Report's own prose is written for the integrity screen, and lifting it
 * onto the home screen would drag that screen's vocabulary here.
 */
export function NeedsAttentionWidget({ report }: { report: NeedsAttentionDto }) {
  return (
    <section aria-labelledby="needs-attention-heading" className="space-y-4">
      <h2 id="needs-attention-heading" className="text-lg font-semibold text-foreground">
        Needs your attention
      </h2>

      {report.items.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <div>
            <p className="text-sm font-medium text-foreground">Nothing is waiting on you</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your books passed their safety checks, every bank statement has been matched, no
              month-end adjustment is due, no month is overdue for closing, and nothing is past its
              due date in either direction.
            </p>
          </div>
        </div>
      ) : (
        <ul className="space-y-3">
          {report.items.map((item) => (
            <AttentionRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AttentionRow({ item }: { item: AttentionItemDto }) {
  const critical = item.severity === 'CRITICAL';

  return (
    <li
      className={cn(
        'rounded-lg border border-l-4 border-border bg-card p-4',
        critical ? 'border-l-destructive' : 'border-l-amber-500',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-start gap-3">
          <AlertTriangle
            className={cn(
              'mt-0.5 h-5 w-5 shrink-0',
              critical ? 'text-destructive' : 'text-muted-foreground',
            )}
            aria-hidden
          />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{item.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{item.whatToDo}</p>
          </div>
        </div>

        {/* D6: the badge says the word, so the colour is never the only
            thing carrying "this one first". */}
        <Badge variant={critical ? 'destructive' : 'warning'}>
          {critical ? 'Urgent' : 'To do'}
        </Badge>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pl-8">
        {/* C-01: the figure is plain foreground ink whatever it says. The
            row around it is what signals urgency. `null` renders nothing at
            all rather than a zero — an item that is not about an amount and
            an item whose amount is zero are different facts (N-07). */}
        {item.amount === null ? (
          <span />
        ) : (
          <span className="text-sm font-semibold tabular-nums text-foreground">
            {formatMoney(item.amount)}
          </span>
        )}
        <Link
          to={item.actionHref}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {item.actionLabel}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </li>
  );
}
