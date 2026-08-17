import * as React from 'react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import type { ControlStateProps } from '@/components/ui/component-state';

/**
 * Standard shadcn/ui Textarea — matches Input's exact border/focus/disabled
 * treatment (Design System §Forms), for the handful of fields that need
 * more than one line (e.g. a reversal reason).
 *
 * It carries the same §6.4 state contract as `Input`, and for the same
 * reasons — see `input.tsx` for the full argument. The one difference worth
 * naming: a read-only textarea keeps `min-h-[80px]` rather than collapsing
 * to its content, so a Viewer's screen does not reflow depending on how
 * much someone happened to type.
 */
export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>, ControlStateProps {}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, loading = false, error, readOnly = false, disabled = false, ...props }, ref) => {
    const baseId = React.useId();
    const errorId = `${baseId}-textarea-error`;
    const describedBy =
      [props['aria-describedby'], error ? errorId : null].filter(Boolean).join(' ') || undefined;

    const field = (
      <textarea
        className={cn(
          'flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm',
          'ring-offset-background placeholder:text-muted-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          'disabled:cursor-not-allowed disabled:opacity-50',
          readOnly &&
            !loading &&
            'border-transparent bg-transparent px-0 cursor-default text-foreground',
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
Textarea.displayName = 'Textarea';

export { Textarea };
