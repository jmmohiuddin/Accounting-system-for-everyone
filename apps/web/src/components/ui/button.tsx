import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import {
  inControlSpinner,
  pressResponse,
  touchTargetOverlay,
} from '@/components/ui/component-state';

/**
 * Standard shadcn/ui Button — the first component installed, proving the
 * Tailwind + shadcn/ui pipeline (tokens, `cn()`, variants) works end to end.
 * Real product screens are Phase 1+ work; this exists for infrastructure
 * verification only.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ' +
    // The press. `transition-colors` used to live here, which meant a
    // button acknowledged a MOUSE (hover) and ignored a finger — on a
    // product whose Record flow is designed at 390px. `pressResponse`
    // carries the colour transition too, so nothing is lost.
    pressResponse +
    ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
    'focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 ' +
    // A disabled button must not appear to take a press it is going to
    // ignore. `pointer-events-none` above stops :active on a mouse; this
    // covers the aria-disabled case and anything that still receives the
    // state.
    'disabled:active:scale-100 aria-disabled:active:scale-100',
  {
    variants: {
      variant: {
        default: 'bg-brand-accent text-brand-accent-foreground hover:bg-brand-accent/90',
        // The FILL token, not the ink one. `--destructive` is sized to be
        // read ON the page; near-white text on it would fail A-09.
        destructive:
          'bg-destructive-surface text-destructive-foreground hover:bg-destructive-surface/90',
        outline: 'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        // 44px (A-04's touch-target minimum) for every size that paints its
        // own box.
        default: 'h-11 px-4 py-2',
        // `sm` stays 36px of PAINT for dense in-row table actions, where a
        // 44px button would set the row height for the whole table. A-04 has
        // no exception for density, so the target is padded out to 44px with
        // a transparent overlay instead: the rule is about the target, not
        // about the ink. See `touchTargetOverlay`.
        sm: cn('h-9 rounded-md px-3', touchTargetOverlay),
        lg: 'h-11 rounded-md px-8',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * §6.4's `loading` state, in the control (§10).
   *
   * Before this existed, every caller hand-rolled `disabled={isSubmitting}`
   * plus a label swap, which is how eighty-one buttons ended up with eighty-
   * one slightly different busy states. It renders a small spinner ahead of
   * the label, sets `aria-busy`, and stops the button responding — the label
   * itself is left alone, because "Record payment" going busy should still
   * say what it is doing rather than turning into a generic "Working…".
   *
   * Deliberately NOT a percentage counter (§10): a number climbing toward
   * its real value is untrustworthy, and worse when what is being counted is
   * the user's own document.
   *
   * Ignored when `asChild` is set — a Slot renders the caller's element and
   * there is nowhere to put a spinner without changing that element's own
   * children.
   */
  loading?: boolean;
  /**
   * What a screen reader hears while `loading`. Announced from a live region
   * so the state change is heard, not just seen (A-07).
   */
  loadingLabel?: string;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      loadingLabel = 'Working…',
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';

    // A Slot has exactly one child by contract; injecting a spinner would
    // break it. Callers using `asChild` (a Link styled as a button) are
    // navigating, not submitting, so there is nothing to be busy about.
    if (asChild) {
      return (
        <Comp
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          disabled={disabled}
          {...props}
        >
          {children}
        </Comp>
      );
    }

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        // `loading` implies un-pressable, but it is NOT the disabled state:
        // disabled means "not right now", loading means "already happening".
        // A caller can still pass `disabled` explicitly and both hold.
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && (
          <>
            <Loader2 className={cn(inControlSpinner, 'mr-2')} aria-hidden="true" />
            {/* A-03/§17: the spinner is decoration; the WORD is the meaning,
                and it has to reach a reader who cannot see the spinner. It
                sits inside the button on purpose — that makes it part of
                the accessible name ("Working… Lock period"), so the state
                is heard on focus and not only at the instant it changed. */}
            <span className="sr-only">{loadingLabel} </span>
          </>
        )}
        {children}
      </Comp>
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
