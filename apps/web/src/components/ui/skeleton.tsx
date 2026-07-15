import { cn } from '@/lib/utils';

/**
 * Loading-state placeholder. The ONLY sanctioned loading indicator shape —
 * screens show a Skeleton matching the eventual content's layout, never a
 * generic spinner-only blank screen (Design System §Loading States).
 */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />;
}

export { Skeleton };
