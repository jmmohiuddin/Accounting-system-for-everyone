import type { ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { ApiError } from '@/api';

/**
 * The standard shape for rendering a TanStack Query result: loading state
 * is ALWAYS a Skeleton (never a spinner — Design System §Loading States),
 * error state is ALWAYS the Alert component (never a bespoke error box),
 * success renders `children`. Every future business page wraps its data
 * fetch in this instead of hand-rolling `if (isLoading) ... if (isError)
 * ...` per screen.
 */
export interface QueryBoundaryProps {
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  /** Defaults to three skeleton lines — pass a shape-matched skeleton for
   * anything more specific than that (Design System: skeletons should
   * approximate the eventual content's layout). */
  loadingFallback?: ReactNode;
  children: ReactNode;
}

const DEFAULT_LOADING_FALLBACK = (
  <div className="space-y-2" role="status" aria-label="Loading">
    <Skeleton className="h-4 w-3/4" />
    <Skeleton className="h-4 w-1/2" />
    <Skeleton className="h-4 w-5/6" />
  </div>
);

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return 'Something went wrong loading this data.';
}

export function QueryBoundary({
  isLoading,
  isError,
  error,
  loadingFallback = DEFAULT_LOADING_FALLBACK,
  children,
}: QueryBoundaryProps) {
  if (isLoading) {
    return <>{loadingFallback}</>;
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't load this</AlertTitle>
        <AlertDescription>{describeError(error)}</AlertDescription>
      </Alert>
    );
  }

  return <>{children}</>;
}
