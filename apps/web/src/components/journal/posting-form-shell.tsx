import type { FormEvent, ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
import { ApiError } from '@/api';

export interface PostingFormShellProps {
  title: string;
  description: string;
  error?: unknown;
  isSubmitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  submitLabel?: string;
  children: ReactNode;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'The backend rejected this entry.';
}

/**
 * Shared layout for every posting form (Card + fields + backend-error
 * Alert + submit/cancel) — no form performs or displays anything other
 * than what the backend's own response says. A field-shape hint (e.g. an
 * `<input pattern>`) is a UI affordance, never a substitute for the
 * backend's actual validation, which is what `error` always renders here.
 */
export function PostingFormShell({
  title,
  description,
  error,
  isSubmitting,
  onSubmit,
  onCancel,
  submitLabel = 'Post entry',
  children,
}: PostingFormShellProps) {
  return (
    <Card>
      <form onSubmit={onSubmit} noValidate={false}>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {children}
          {error !== undefined && error !== null && (
            <Alert variant="destructive">
              <AlertTitle>Couldn't post this entry</AlertTitle>
              <AlertDescription>{describeError(error)}</AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Posting…' : submitLabel}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
