import { cn } from '@/lib/utils';

/**
 * Loading-state placeholder. The ONLY sanctioned loading indicator shape —
 * screens show a Skeleton matching the eventual content's layout, never a
 * generic spinner-only blank screen (Design System §Loading States).
 *
 * A-08: the pulse stops under `prefers-reduced-motion: reduce`. This is the
 * most-rendered animation in the app — every table, card and report section
 * puts several on screen at once while it loads — so a page mid-load was the
 * single largest source of motion for a reader who asked for less of it. The
 * block still renders, still holds the layout, and still says "not here
 * yet"; it simply stops breathing.
 */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('animate-pulse motion-reduce:animate-none rounded-md bg-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
