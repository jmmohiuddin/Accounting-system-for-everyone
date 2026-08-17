import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { focusRing, microFeedback } from '@/components/ui/component-state.js';
import { cn } from '@/lib/utils';
import { reportGuidance } from './report-guidance.js';

/**
 * "How to read this" — on every report (FR-185).
 *
 * A disclosure, using the one disclosure shape this design system has
 * (Design System §5): a `<button>` carrying `aria-expanded` and
 * `aria-controls`, over a region with a matching `id` that is hidden with
 * the `hidden` attribute rather than unmounted, so assistive technology and
 * tests both see one stable region.
 *
 * Closed by default. The reader came to the report to read the report; §14's
 * rule is explain once and get out of the way, and a block of guidance
 * permanently occupying the top of a report the reader has understood for
 * months is the opposite of that.
 *
 * States (§6.4): `default` · `hover` · `focus-visible` · `active` on the
 * trigger, plus collapsed/expanded. No `loading` or `error` — the copy is
 * local and static. `empty` is rendering nothing when a report has no
 * guidance written yet, which is preferable to an empty box. `read-only`
 * does not apply.
 */

export interface HowToReadThisProps {
  /** A key from `report-guidance.ts` — normally the report's own route. */
  report: string;
  defaultOpen?: boolean;
  className?: string;
}

export function HowToReadThis({ report, defaultOpen = false, className }: HowToReadThisProps) {
  const guidance = reportGuidance(report);
  const [open, setOpen] = useState(defaultOpen);
  const regionId = useId();

  if (!guidance) return null;

  return (
    // `border-strong` — the edge of an interactive disclosure is a control
    // boundary the reader has to locate, not a rule between rows (A-09).
    <div className={cn('rounded-lg border border-strong', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((previous) => !previous)}
        className={cn(
          'flex h-11 w-full items-center justify-between gap-2 rounded-lg px-4 text-left',
          'text-sm font-medium text-foreground hover:bg-accent active:opacity-80',
          microFeedback,
          focusRing,
        )}
      >
        How to read this
        <ChevronDown
          className={cn(
            // §10 state change: 180ms ease-out. Spelled as an arbitrary
            // property so it cannot be read as an animation-duration and
            // dropped — see the same note in `ui/popover.tsx`.
            'h-4 w-4 shrink-0 text-muted-foreground transition-transform ease-out',
            '[transition-duration:180ms] motion-reduce:transition-none',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      <div id={regionId} hidden={!open} className="border-t border-border px-4 py-3">
        <ul className="flex flex-col gap-2">
          {guidance.points.map((point) => (
            <li key={point} className="text-sm leading-relaxed text-muted-foreground">
              {point}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
