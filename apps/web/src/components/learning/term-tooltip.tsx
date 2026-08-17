import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Popover } from '@/components/ui/popover.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { cn } from '@/lib/utils';
import { useTermFigure } from './term-figure.js';
import { useTermWording } from './use-term-wording.js';

/**
 * Term tooltip (Document 8 §14, FR-180).
 *
 * Tap or hover any accounting term and you get two sentences and, where one
 * exists, your own current figure. Hover is the *extra*; tap and Enter are
 * the guarantees (A-05), which is the whole reason this is a popover.
 *
 * The panel always shows both names for the concept — the plain one and the
 * accounting one — in either mode. That is V-02: a reader in Simple mode who
 * never sees the real vocabulary can never learn it, and learning it is a
 * product goal, not a side effect.
 *
 * States (§6.4): `default` · `hover` · `focus-visible` · `active` ·
 * `disabled` (inherited from Popover) · `loading` (the figure, as a
 * Skeleton) · `error` (the figure could not be read) · `empty` (the concept
 * has no figure of the reader's own — the panel is the explanation alone).
 * `read-only` does not apply: nothing here is editable for anyone.
 */

export interface TermTooltipProps {
  /** A key from the glossary — see `glossary-content.ts`. */
  concept: string;
  /**
   * Override the trigger's visible text. Use it where the surrounding
   * sentence needs a different grammatical form; the panel still shows the
   * concept's real names.
   */
  children?: ReactNode;
  /**
   * `inline` — an underlined word inside a sentence (the default).
   * `icon` — a 16px question affordance beside a heading or a figure, for
   * places where underlining the label itself would read as a link.
   */
  variant?: 'inline' | 'icon';
  className?: string;
  disabled?: boolean;
}

export function TermTooltip({
  concept,
  children,
  variant = 'inline',
  className,
  disabled = false,
}: TermTooltipProps) {
  const term = useTermWording(concept);

  return (
    <Popover
      label={`What ${term.label} means`}
      openOnHover
      showCloseButton
      inlineHitArea={variant === 'inline'}
      disabled={disabled}
      triggerAriaLabel={variant === 'icon' ? `What ${term.label} means` : undefined}
      triggerClassName={cn(
        variant === 'inline'
          ? 'border-b border-dashed border-muted-foreground/70 text-inherit hover:border-foreground'
          : 'h-11 w-11 justify-center text-muted-foreground hover:text-foreground',
        className,
      )}
      trigger={
        variant === 'icon' ? (
          <Info className="h-4 w-4" aria-hidden="true" />
        ) : (
          (children ?? term.label)
        )
      }
    >
      <TermPanel concept={concept} />
    </Popover>
  );
}

/** Split out so the figure query only mounts once the panel does — nothing
 * is fetched for a tooltip nobody opened. */
function TermPanel({ concept }: { concept: string }) {
  const term = useTermWording(concept);
  const figureState = useTermFigure(term.entry?.figure, true);

  return (
    <div className="flex flex-col gap-2 pr-10">
      <div>
        <p className="text-sm font-semibold text-foreground">{term.label}</p>
        {/* V-02 — the other name, in both directions, always present. */}
        <p className="text-xs text-muted-foreground" data-accounting-term>
          {term.mode === 'simple' ? 'Also called' : 'In plain words'}: {term.otherLabel}
        </p>
      </div>

      {term.entry ? (
        <p className="text-sm leading-relaxed text-foreground">{term.entry.explanation}</p>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          There is no explanation written for this one yet.
        </p>
      )}

      {figureState.status === 'loading' && (
        <div className="flex flex-col gap-1" role="status" aria-label="Loading your figure">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-5 w-24" />
        </div>
      )}
      {figureState.status === 'error' && (
        <p className="text-xs text-muted-foreground">Your own figure could not be read just now.</p>
      )}
      {figureState.status === 'ready' && (
        <div className="rounded-md bg-muted px-3 py-2">
          <p className="text-xs text-muted-foreground">{figureState.figure.label}</p>
          <p className="text-sm font-semibold tabular-nums text-foreground">
            {figureState.figure.value}
          </p>
        </div>
      )}

      <Link
        to={`/glossary?term=${encodeURIComponent(concept)}`}
        className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        Open in the glossary
      </Link>
    </div>
  );
}
