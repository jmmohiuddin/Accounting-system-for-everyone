import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import type { ControlStateProps } from '@/components/ui/component-state';

/**
 * Native `<select>`, styled to match Input — deliberately not a Radix
 * Select. A native element gets full keyboard support (type-to-select,
 * arrow keys, Escape) and correct mobile behavior for free, and every use
 * of this so far (account/money-account/founder/entry-type pickers) is a
 * plain single-choice list with no need for rich option content.
 *
 * ── The §6.4 state contract, and the one judgement call in it ───────────
 *
 * `disabled` · `loading` · `error` behave exactly as they do on `Input`.
 *
 * `readOnly` needed a decision, because **HTML has no `readonly` for
 * `<select>`** — the attribute exists on `<input>` and `<textarea>` and
 * nowhere else, which is a genuine gap in the platform rather than an
 * oversight here. The three available readings, and why this one:
 *
 * 1. Use `disabled`. Rejected: it dims the control and drops it from the
 *    tab order, which is precisely the "Viewer feels broken rather than
 *    scoped" failure §6.4 names. A Viewer's value must stay readable.
 * 2. Swap the `<select>` for a `<span>` holding the chosen label.
 *    Rejected: the component does not reliably know that label — the
 *    options are the caller's children and the value may be uncontrolled —
 *    and a control that sometimes renders the wrong text is worse than one
 *    that renders none.
 * 3. **Chosen:** keep the real `<select>`, keep it focusable and readable,
 *    mark it `aria-readonly`, strip the affordances that promise it can be
 *    changed (the chevron, the border, the fill), and refuse the
 *    interactions that would change it. The value stays reachable by
 *    keyboard and by screen reader; nothing about it suggests it is yours
 *    to edit.
 *
 * Recorded here rather than left as silent precedent, per §21.
 */
export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement>, ControlStateProps {}

/** Keys that would change a native select's value. Tab, Escape, Home/End
 * and the modifier combinations a screen reader uses are all left alone. */
function noop() {
  /* the value cannot change while the control is inert */
}

const VALUE_CHANGING_KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
  ' ',
  'Enter',
]);

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      children,
      loading = false,
      error,
      readOnly = false,
      disabled = false,
      onMouseDown,
      onKeyDown,
      onChange,
      ...props
    },
    ref,
  ) => {
    const baseId = React.useId();
    const errorId = `${baseId}-select-error`;
    const describedBy =
      [props['aria-describedby'], error ? errorId : null].filter(Boolean).join(' ') || undefined;

    // `loading` is inert for the same reason as read-only, but it keeps the
    // editable chrome: the control is coming back, it has not been taken
    // away.
    const inert = readOnly || loading;

    const control = (
      <div className="relative">
        <select
          className={cn(
            'flex h-11 w-full appearance-none rounded-md border border-input bg-background px-3 py-2 pr-8 text-sm',
            'ring-offset-background',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50',
            readOnly &&
              !loading &&
              'border-transparent bg-transparent px-0 pr-0 cursor-default text-foreground',
            error && 'border-destructive',
            className,
          )}
          ref={ref}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-busy={loading || undefined}
          aria-readonly={readOnly || undefined}
          onMouseDown={
            inert
              ? (event) => {
                  // Stops the option list opening at all. Focus still lands
                  // on the control, so the value is still announced.
                  event.preventDefault();
                }
              : onMouseDown
          }
          onKeyDown={
            inert
              ? (event) => {
                  if (VALUE_CHANGING_KEYS.has(event.key)) event.preventDefault();
                }
              : onKeyDown
          }
          // A no-op rather than `undefined`: a controlled `<select value=…>`
          // with no handler makes React warn and suggest `readOnly`, which
          // is the very attribute the platform does not give `<select>`.
          onChange={inert ? noop : onChange}
          {...props}
          aria-describedby={describedBy}
        >
          {children}
        </select>
        {/* The chevron IS the affordance. A read-only value should not carry
            one, because it promises a menu that will not open. */}
        {!readOnly && (
          <ChevronDown
            className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
        )}
      </div>
    );

    if (!error) return control;

    return (
      <div className="flex flex-col gap-1">
        {control}
        <ControlMessage id={errorId} tone="error">
          {error}
        </ControlMessage>
      </div>
    );
  },
);
Select.displayName = 'Select';

export { Select };
