import { Check, Filter, Loader2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyNote } from '@/components/ui/empty-note';
import {
  containerQueryRoot,
  disabledControl,
  focusRing,
  microFeedback,
  resolveInteractivity,
  touchTarget,
  type ControlStateProps,
} from '@/components/ui/component-state';

/**
 * Filter Chips — Document 8 §6.3.
 *
 * Multi-state list filters: All / Overdue / Low stock.
 *
 * ── Not a Badge, and not a Segmented Control ────────────────────────────
 *
 * A `Badge` is read-only status. It says "this invoice IS overdue" and is a
 * `<div>` with no role. A chip is a CONTROL that reflects a query — it says
 * "show me only the overdue ones" — so it is a `<button>` carrying
 * `aria-pressed`. They look similar on purpose (both are pill-shaped) and
 * mean opposite things, which is exactly why the interactive one must be
 * announced as a control and the status one must not.
 *
 * And unlike `SegmentedControl`, chips are INDEPENDENT toggles: several can
 * be on at once, so they are `aria-pressed` buttons in a `group`, each its
 * own tab stop, rather than a single-answer `radiogroup`. Getting this
 * backwards tells a screen-reader user the opposite of what the filter bar
 * can do.
 *
 * ── The "All" chip ──────────────────────────────────────────────────────
 *
 * Pass its value as `exclusiveValue`. Selecting it clears every other chip;
 * selecting any other chip clears it. Deselecting the last remaining chip
 * falls back to it, because a filter bar with nothing selected and a list
 * showing everything is a lie about the query.
 */
export interface FilterChip {
  value: string;
  label: string;
  /**
   * Matching-record count. Rendered as text beside the label and folded into
   * the accessible name, so "Overdue, 4" is heard, not just "Overdue".
   */
  count?: number;
  /** Optional 16px leading icon. Decorative — the label carries the meaning. */
  icon?: LucideIcon;
  /** "Not right now" — dimmed. Use `disabledReason` to say why. */
  disabled?: boolean;
  /** Plain-language reason, rendered (never hover-only, A-05). */
  disabledReason?: string;
}

export interface FilterChipsProps extends ControlStateProps {
  /** Accessible name for the chip group — "Filter invoices". Required (A-02). */
  label: string;
  chips: FilterChip[];
  /** Currently applied filter values. */
  value: string[];
  onValueChange: (value: string[]) => void;
  /**
   * The value of the "everything" chip, if there is one. Mutually exclusive
   * with every other chip in both directions.
   */
  exclusiveValue?: string;
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
}

export function FilterChips({
  label,
  chips,
  value,
  onValueChange,
  exclusiveValue,
  disabled,
  readOnly,
  loading,
  error,
  className,
  emptyTitle = 'No filters for this list yet',
  emptyDescription = 'Ways to narrow this list down will appear here once there is enough in it to narrow.',
}: FilterChipsProps) {
  const baseId = React.useId();
  const errorId = `${baseId}-chips-error`;
  const readOnlyId = `${baseId}-chips-readonly`;
  const { isDisabled, isReadOnly, isInert } = resolveInteractivity({ disabled, readOnly, loading });

  if (chips.length === 0) {
    return (
      <div className={className}>
        <EmptyNote icon={Filter} title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  function toggle(chip: FilterChip) {
    if (isInert || chip.disabled) return;

    if (exclusiveValue !== undefined && chip.value === exclusiveValue) {
      onValueChange([exclusiveValue]);
      return;
    }

    const isOn = value.includes(chip.value);
    const withoutExclusive = value.filter((v) => v !== exclusiveValue);
    const next = isOn
      ? withoutExclusive.filter((v) => v !== chip.value)
      : [...withoutExclusive, chip.value];

    // Never leave the bar claiming "no filter" while the list shows all.
    if (next.length === 0 && exclusiveValue !== undefined) {
      onValueChange([exclusiveValue]);
      return;
    }
    onValueChange(next);
  }

  const describedBy =
    [error ? errorId : null, isReadOnly ? readOnlyId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-2', containerQueryRoot, className)}>
      <div
        role="group"
        aria-label={label}
        aria-busy={loading || undefined}
        aria-readonly={isReadOnly || undefined}
        aria-disabled={isDisabled || undefined}
        aria-describedby={describedBy}
        className={cn(
          // §5: 8px between chips at any width. The container query switches
          // the bar from a wrapping cloud to a single scrolling row when the
          // component sits in a narrow column (a drawer, a sidebar) — the
          // same bar in the main column wraps, because there it has room.
          'flex gap-2',
          'flex-nowrap overflow-x-auto [@container_(min-width:30rem)]:flex-wrap',
          '[@container_(min-width:30rem)]:overflow-visible',
          isDisabled && 'pointer-events-none opacity-50',
        )}
      >
        {chips.map((chip) => {
          const isOn = value.includes(chip.value);
          const Icon = chip.icon;
          const countLabel = chip.count === undefined ? '' : `, ${chip.count}`;

          // READ-ONLY: not a dimmed button — not a button at all. Full
          // contrast, no pointer, nothing that suggests it could be
          // pressed. This is the state a Viewer sees, and a Viewer who is
          // shown greyed-out controls concludes the app is broken (§6.4).
          if (isReadOnly) {
            return (
              <span
                key={chip.value}
                className={cn(
                  'inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm',
                  isOn
                    ? 'border-transparent bg-primary font-semibold text-primary-foreground'
                    : 'border-border font-medium text-muted-foreground',
                )}
              >
                {isOn && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {Icon && !isOn && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {chip.label}
                {chip.count !== undefined && (
                  <span className="text-xs tabular-nums">{chip.count}</span>
                )}
                {/* A-03/D6: the fill is never the only carrier of "applied". */}
                <span className="sr-only">{isOn ? ' — applied' : ' — not applied'}</span>
              </span>
            );
          }

          return (
            <button
              key={chip.value}
              type="button"
              // Independent toggle, NOT a radio. See this file's header.
              aria-pressed={isOn}
              aria-label={`${chip.label}${countLabel}`}
              disabled={Boolean(chip.disabled) || isDisabled || loading}
              onClick={() => toggle(chip)}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-full border px-4 text-sm',
                touchTarget,
                microFeedback,
                focusRing,
                disabledControl,
                isOn
                  ? // ≥3:1 against the page in both themes (A-09), and the
                    // check icon plus the sr-only word mean the fill is never
                    // the sole carrier of state (A-03).
                    'border-transparent bg-primary font-semibold text-primary-foreground'
                  : 'border-border font-medium text-foreground',
                !isOn && !chip.disabled && 'hover:bg-accent hover:text-accent-foreground',
                isOn && !chip.disabled && 'hover:bg-primary/90',
                // §10: press feedback is a colour change, not a transform.
                // Nothing in this product bounces.
                !isOn && !chip.disabled && 'active:bg-secondary',
              )}
            >
              {loading && isOn ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : isOn ? (
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span aria-hidden="true">{chip.label}</span>
              {chip.count !== undefined && (
                <span aria-hidden="true" className="text-xs tabular-nums">
                  {chip.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {chips.some((chip) => chip.disabled && chip.disabledReason) && !isReadOnly && (
        <ul className="flex flex-col gap-1">
          {chips
            .filter((chip) => chip.disabled && chip.disabledReason)
            .map((chip) => (
              <li key={chip.value} className="text-xs text-muted-foreground">
                <span className="font-semibold">{chip.label}</span> — {chip.disabledReason}
              </li>
            ))}
        </ul>
      )}

      {isReadOnly && !error && (
        <ControlMessage id={readOnlyId} tone="readOnly">
          These are the filters this list was produced with.
        </ControlMessage>
      )}
      {error && (
        <ControlMessage id={errorId} tone="error">
          {error}
        </ControlMessage>
      )}
    </div>
  );
}
