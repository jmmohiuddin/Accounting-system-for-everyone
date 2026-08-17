import { LayoutGrid, Loader2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyNote } from '@/components/ui/empty-note';
import {
  disabledControl,
  focusRing,
  microFeedback,
  resolveInteractivity,
  touchTarget,
  type ControlStateProps,
} from '@/components/ui/component-state';

/**
 * Segmented Control — Document 8 §6.3.
 *
 * The mutually exclusive view switch: Month / Quarter / Year, Accrual /
 * Cash, Unadjusted / Adjusted, Direct / Indirect.
 *
 * ── Why this is a radiogroup and not a row of toggle buttons ────────────
 *
 * §6.3 is explicit, and the reason is not pedantry. A row of
 * `aria-pressed` toggle buttons tells a screen-reader user "button,
 * Accrual, pressed" — four independent switches that happen to sit next to
 * each other, any number of which could be on. A radiogroup tells them
 * "Basis, radio group, Accrual, selected, 1 of 2" — one question with one
 * answer. On a financial statement the difference between "Accrual" and
 * "Cash" changes every figure on the screen, so a user who cannot tell that
 * the options are exclusive cannot tell what they are looking at.
 *
 * That is why `FilterChips` — which *is* a row of independent toggles — uses
 * `aria-pressed`, and this does not. The two look similar and mean opposite
 * things.
 *
 * Keyboard (WAI-ARIA radiogroup): one tab stop for the whole group, arrows
 * move between options and select as they go, Home/End jump to the ends,
 * Space and Enter select. Disabled options are skipped, never landed on.
 */
export interface SegmentedControlOption<T extends string = string> {
  value: T;
  /** The accessible name and the visible label — never an icon alone (§17). */
  label: string;
  /** Optional 16px leading icon. Decorative: the label always carries the meaning. */
  icon?: LucideIcon;
  /** "Not right now" for this option only — dimmed and skipped by the arrows. */
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> extends ControlStateProps {
  /**
   * The group's accessible name — "Reporting period", "Basis". Required:
   * A-02 has no exception for a control whose meaning "looks obvious".
   */
  label: string;
  options: SegmentedControlOption<T>[];
  value: T | null;
  onValueChange: (value: T) => void;
  /** Optional visible label rendered above the control and used as the group name. */
  showLabel?: boolean;
  className?: string;
  /** §11.3 copy for the case where a caller has no options to offer. */
  emptyTitle?: string;
  emptyDescription?: string;
}

export function SegmentedControl<T extends string = string>({
  label,
  options,
  value,
  onValueChange,
  showLabel = false,
  disabled,
  readOnly,
  loading,
  error,
  className,
  emptyTitle = 'No views to switch between yet',
  emptyDescription = 'The alternative views for this report will appear here once it has data behind it.',
}: SegmentedControlProps<T>) {
  const reactId = React.useId();
  const groupId = `${reactId}-segmented`;
  const labelId = `${groupId}-label`;
  const errorId = `${groupId}-error`;
  const readOnlyId = `${groupId}-readonly`;

  const { isDisabled, isReadOnly, isInert } = resolveInteractivity({ disabled, readOnly, loading });
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);

  // §11.3 — empty is a first-class state, and it is never a bare "No data".
  if (options.length === 0) {
    return (
      <div className={className}>
        {showLabel && (
          <p id={labelId} className="mb-1 text-xs font-semibold text-muted-foreground">
            {label}
          </p>
        )}
        <EmptyNote icon={LayoutGrid} title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  const selectedIndex = options.findIndex((option) => option.value === value);
  const firstEnabled = options.findIndex((option) => !option.disabled);
  // Roving tabindex: the group is ONE tab stop, landing on the current answer.
  const tabStopIndex = selectedIndex >= 0 ? selectedIndex : firstEnabled;

  function moveTo(startIndex: number, step: number) {
    // Read-only moves nothing: the answer is not the reader's to change.
    if (isInert) return;
    const count = options.length;
    for (let hop = 1; hop <= count; hop += 1) {
      const next = (startIndex + step * hop + count * count) % count;
      const option = options[next];
      if (!option || option.disabled) continue;
      refs.current[next]?.focus();
      onValueChange(option.value);
      return;
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        moveTo(index, 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        moveTo(index, -1);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(-1, 1);
        break;
      case 'End':
        event.preventDefault();
        moveTo(options.length, -1);
        break;
      default:
        break;
    }
  }

  const describedBy =
    [error ? errorId : null, isReadOnly ? readOnlyId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {showLabel && (
        <span id={labelId} className="text-xs font-semibold text-muted-foreground">
          {label}
        </span>
      )}
      <div
        role="radiogroup"
        aria-label={showLabel ? undefined : label}
        aria-labelledby={showLabel ? labelId : undefined}
        aria-busy={loading || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        // Read-only and disabled are different words to assistive tech for
        // the same reason they are different treatments on screen (§6.4).
        aria-readonly={isReadOnly || undefined}
        aria-disabled={isDisabled || undefined}
        className={cn(
          'inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-lg border p-1',
          'bg-muted',
          error ? 'border-destructive' : 'border-input',
          // Disabled: dimmed, "not right now". Read-only gets NO dimming —
          // a Viewer reading which basis a statement is on must see it at
          // exactly the same contrast an Editor does.
          isDisabled && 'pointer-events-none opacity-50',
        )}
      >
        {options.map((option, index) => {
          const isSelected = option.value === value;
          const optionDisabled = isDisabled || Boolean(option.disabled);
          const Icon = option.icon;

          return (
            <button
              key={option.value}
              ref={(node) => {
                refs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={optionDisabled || loading}
              // In read-only the selected answer stays reachable so a keyboard
              // user can read it; the others leave the tab order because
              // there is nothing there to do.
              tabIndex={isReadOnly ? (isSelected ? 0 : -1) : index === tabStopIndex ? 0 : -1}
              onClick={() => {
                if (isInert || option.disabled) return;
                onValueChange(option.value);
              }}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={cn(
                'inline-flex shrink-0 items-center justify-center gap-2 rounded-md px-4 text-sm',
                touchTarget,
                microFeedback,
                focusRing,
                disabledControl,
                isSelected
                  ? // The selected state must be identifiable at ≥3:1 (A-09).
                    // `primary` ink on the `muted` track clears that in both
                    // themes; a subtle tint would not.
                    'bg-primary font-semibold text-primary-foreground'
                  : 'font-medium text-muted-foreground',
                // A-05: hover is an enhancement on top of an already-complete
                // control, never the only way to see anything.
                !isSelected && !isInert && 'hover:bg-background hover:text-foreground',
                !isSelected && !isInert && 'active:bg-background',
                // Read-only: content, not a control. No pointer, no hover.
                isReadOnly && 'cursor-default',
              )}
            >
              {loading && isSelected ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              {option.label}
            </button>
          );
        })}
      </div>

      {isReadOnly && !error && (
        <ControlMessage id={readOnlyId} tone="readOnly">
          This is the view this report was produced on. Ask an editor to change it.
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
