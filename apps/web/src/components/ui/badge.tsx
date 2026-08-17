import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Status/label chip — e.g. "Reconciled", "Overdue", "Excellent". `success`
 * and `warning` are semantic state colors, NOT brand colors — see Design
 * System §Color Palette for why these are a separate category from the
 * single brand-accent color.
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
        success: 'border-transparent bg-emerald-600 text-white dark:bg-emerald-500',
        warning: 'border-transparent bg-amber-500 text-white dark:bg-amber-600',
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
