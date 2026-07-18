import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { QueryBoundary } from '@/components/query-boundary.js';

/**
 * Shared shape for every stub page below — proves the full platform stack
 * (route -> auth gate -> query hook -> SDK -> REST -> realtime
 * invalidation) works end to end for each domain, WITHOUT designing an
 * actual business screen (explicitly out of scope for Phase 1E). Each
 * page's real UI is a Phase 1 (Ledger Foundation, Security Shell &
 * Correct Founder Equity — later steps)/Phase 2+ concern.
 */
export function PlaceholderPage({
  title,
  isLoading,
  isError,
  error,
  data,
}: {
  title: string;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  data: unknown;
}) {
  return (
    <div className="space-y-4 p-6">
      <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm text-muted-foreground">
            Platform verification — real UI not built yet
          </CardTitle>
        </CardHeader>
        <CardContent>
          <QueryBoundary isLoading={isLoading} isError={isError} error={error}>
            <pre className="max-h-96 overflow-auto rounded-md bg-muted p-4 text-xs">
              {JSON.stringify(data, null, 2)}
            </pre>
          </QueryBoundary>
        </CardContent>
      </Card>
    </div>
  );
}
