import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Status/label chip — e.g. "Reconciled", "Overdue", "Excellent". `success`
 * and `warning` are semantic state colors, NOT brand colors — see Design
 * System §Color Palette for why these are a separate category from the
 * single brand-accent color.
 *
 * ── Filled or tinted, and why the two are not the same thing ────────────
 *
 * `success` and `warning` used to be `bg-emerald-600` and `bg-amber-500`:
 * raw Tailwind palette values, in a design system whose first governance
 * rule (G-01) is that no screen introduces a colour on its own. They were
 * not carelessness — `--success` and `--warning` did not exist, so there
 * was nothing else to reach for. They do now, and these are tokens.
 *
 * They also stopped being solid fills, which is the design decision rather
 * than the token substitution:
 *
 * - **Filled** — `default`, `secondary`, `destructive`. The system asserting
 *   something. `destructive` stays loud because C-03 calls a failed
 *   integrity check the one place in the product where alarm is
 *   proportionate.
 * - **Tinted** — `success`, `warning`. A status the RECORD carries, not a
 *   claim the interface is making. A bank-matching screen with forty solid
 *   green chips down one edge is exactly the loudness D2 rules out ("quiet
 *   by default, loud only where it matters"), and the chip was shouting on
 *   behalf of a row that was merely fine.
 *
 * Measured, ink on its own 10% tint, over both --background and --card:
 * warning 5.25:1 / 5.46:1 light and 6.32:1 / 5.88:1 dark; success 5.13:1 /
 * 5.34:1 light and 6.49:1 / 6.03:1 dark. All clear A-09's 4.5:1.
 *
 * D6 still holds and is unaffected: the chip says "Overdue". The colour has
 * never been the carrier.
 */
const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ' +
    'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        // The FILL token, not the ink one — `--destructive` is now sized for
        // reading ON the page, and near-white text on it would fail A-09.
        destructive: 'border-transparent bg-destructive-surface text-destructive-foreground',
        success: 'border-transparent bg-success/10 text-success',
        warning: 'border-transparent bg-warning/10 text-warning',
        outline: 'text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
