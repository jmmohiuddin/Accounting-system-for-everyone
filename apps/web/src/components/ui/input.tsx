import * as React from 'react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import type { ControlStateProps } from '@/components/ui/component-state';

/**
 * Standard shadcn/ui Input — every text/number entry field in the app uses
 * this, never a bare <input> with inline styling (Design System §Forms).
 *
 * ── The §6.4 state contract ─────────────────────────────────────────────
 *
 * `disabled` · `loading` · `error` · `readOnly` are all first-class here,
 * for the reason §6.4 gives: a field that leaves any of them to the caller
 * gets four different versions of that state across the app. In particular:
 *
 * - **`readOnly` is not `disabled`.** A Viewer's field is legible at FULL
 *   contrast with no interaction affordance — the border and the fill drop
 *   away and it reads as the value it holds, because a Viewer looking at a
 *   record is doing exactly what the record is for. A disabled field is
 *   dimmed and says "not right now". Confusing the two makes a Viewer feel
 *   broken rather than scoped.
 * - **`error` renders inline, below the field, never as a toast** (F-04):
 *   a toast is a message the user cannot re-read, and a field error is
 *   precisely the message they need to re-read while they fix it. It is
 *   associated with the field via `aria-describedby`, not merely placed
 *   near it (A-11), and `aria-invalid` says so programmatically.
 * - **`loading` is busy, not broken.** The field goes read-only and sets
 *   `aria-busy` — it keeps its value at full contrast rather than dimming,
 *   because what the user typed is still true while it is being saved.
 *
 * When no `error` is given the component renders a bare `<input>`, exactly
 * as it always has, so no existing caller's layout moves.
 */
export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement>, ControlStateProps {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    { className, type, loading = false, error, readOnly = false, disabled = false, ...props },
    ref,
  ) => {
    const baseId = React.useId();
    const errorId = `${baseId}-input-error`;
    const describedBy =
      [props['aria-describedby'], error ? errorId : null].filter(Boolean).join(' ') || undefined;

    const field = (
      <input
        type={type}
        className={cn(
          'flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm',
          'ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium',
          'placeholder:text-muted-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          'disabled:cursor-not-allowed disabled:opacity-50',
          // Read-only: rendered as content. No border, no fill, no cursor
          // affordance — and NOTHING dimmed. `loading` deliberately keeps
          // the editable chrome, because the field is coming back.
          readOnly &&
            !loading &&
            'border-transparent bg-transparent px-0 cursor-default text-foreground',
          // A-09/D6: the red edge is the second carrier, never the only one
          // — the words below the field are the first.
          error && 'border-destructive',
          className,
        )}
        ref={ref}
        readOnly={readOnly || loading}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-busy={loading || undefined}
        aria-readonly={readOnly || undefined}
        {...props}
        aria-describedby={describedBy}
      />
    );

    if (!error) return field;

    return (
      <div className="flex flex-col gap-1">
        {field}
        <ControlMessage id={errorId} tone="error">
          {error}
        </ControlMessage>
      </div>
    );
  },
);
Input.displayName = 'Input';

export { Input };
