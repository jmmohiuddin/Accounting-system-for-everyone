import * as ToastPrimitives from '@radix-ui/react-toast';
import { cva, type VariantProps } from 'class-variance-authority';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Standard shadcn/ui Toast (built on Radix) — the ONLY toast/notification
 * primitive in the app, following the Design System's "compose from the
 * shared library, no bespoke pattern per screen" rule (same as Dialog and
 * ConfirmDialog). Semantic state colors only (destructive), never the
 * brand accent — a toast is a status message, not a brand moment.
 */

const ToastProvider = ToastPrimitives.Provider;

const ToastViewport = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Viewport>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Viewport
    ref={ref}
    className={cn(
      'fixed top-0 z-[100] flex max-h-screen w-full flex-col-reverse p-4 sm:bottom-0 sm:right-0 ' +
        'sm:top-auto sm:flex-col md:max-w-[420px]',
      className,
    )}
    {...props}
  />
));
ToastViewport.displayName = ToastPrimitives.Viewport.displayName;

const toastVariants = cva(
  'group pointer-events-auto relative flex w-full items-start justify-between space-x-4 ' +
    'overflow-hidden rounded-md border p-4 shadow-lg transition-all ' +
    'data-[state=open]:animate-in data-[state=closed]:animate-out ' +
    'data-[swipe=end]:animate-out data-[state=closed]:fade-out-80 ' +
    'data-[state=closed]:slide-out-to-right-full data-[state=open]:slide-in-from-top-full ' +
    'data-[state=open]:sm:slide-in-from-bottom-full ' +
    // A-08. A toast slides in from off-screen, which is the loudest motion
    // in the app and the one a motion-sensitive reader least wants; the
    // toast still appears and still announces, it simply arrives in place.
    'motion-reduce:animate-none',
  {
    variants: {
      variant: {
        default: 'border-border bg-background text-foreground',
        destructive: 'border-destructive bg-destructive-surface text-destructive-foreground',
        // Semantic state colour, not a brand colour, and now the actual
        // token rather than the two raw emeralds that stood in for it while
        // `--success` did not exist. One value replaces a light/dark pair,
        // so this can no longer drift from Badge and Alert by being edited
        // in one file and not in the others (G-01).
        success: 'border-success/50 bg-background text-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root> & VariantProps<typeof toastVariants>
>(({ className, variant, ...props }, ref) => (
  <ToastPrimitives.Root
    ref={ref}
    className={cn(toastVariants({ variant }), className)}
    {...props}
  />
));
Toast.displayName = ToastPrimitives.Root.displayName;

const ToastAction = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Action>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Action>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Action
    ref={ref}
    className={cn(
      // A-04: 44px, not the upstream 32px. A toast action is the offer of an
      // undo or a retry, and it is the one control in the app the user has
      // only a few seconds to hit — the last place to make a target small.
      'inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border bg-transparent ' +
        'px-3 text-sm font-medium transition-colors motion-reduce:transition-none ' +
        'hover:bg-secondary focus:outline-none ' +
        'focus:ring-2 focus:ring-ring disabled:pointer-events-none disabled:opacity-50',
      className,
    )}
    {...props}
  />
));
ToastAction.displayName = ToastPrimitives.Action.displayName;

const ToastClose = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Close>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Close>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Close
    ref={ref}
    className={cn(
      // A-04: 16px of ink in a 44px box. A dismiss cross should not compete
      // with the toast's own action for attention, so the paint stays small
      // and the target grows around it.
      'absolute right-1 top-1 inline-flex h-11 w-11 items-center justify-center rounded-md ' +
        'text-foreground/50 opacity-0 transition-opacity motion-reduce:transition-none ' +
        'hover:text-foreground focus:opacity-100 focus:outline-none focus:ring-2 ' +
        'group-hover:opacity-100',
      className,
    )}
    toast-close=""
    {...props}
  >
    <X className="h-4 w-4" />
  </ToastPrimitives.Close>
));
ToastClose.displayName = ToastPrimitives.Close.displayName;

const ToastTitle = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Title>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Title ref={ref} className={cn('text-sm font-semibold', className)} {...props} />
));
ToastTitle.displayName = ToastPrimitives.Title.displayName;

const ToastDescription = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Description>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Description
    ref={ref}
    className={cn('text-sm text-muted-foreground', className)}
    {...props}
  />
));
ToastDescription.displayName = ToastPrimitives.Description.displayName;

type ToastActionElement = React.ReactElement<typeof ToastAction>;

export {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  toastVariants,
  type ToastActionElement,
};
export type ToastProps = React.ComponentPropsWithoutRef<typeof Toast>;
