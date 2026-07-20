import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Undo2 } from 'lucide-react';
import { useJournalEntry, useReverseJournalEntry } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { Textarea } from '@/components/ui/textarea.js';
import { Label } from '@/components/ui/label.js';
import { EntryTypeBadge } from '@/components/journal/entry-type-badge.js';
import { JournalLinesTable } from '@/components/journal/journal-lines-table.js';
import { TraceDialog } from '@/components/audit/trace-dialog.js';
import { useNotify } from '@/providers';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading journal entry">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function JournalDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const notify = useNotify();
  const { data: entry, isLoading, isError, error } = useJournalEntry(id);
  const reverseMutation = useReverseJournalEntry();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [traceOpen, setTraceOpen] = useState(false);

  const canReverse = entry ? entry.entryType !== 'REVERSAL' && !entry.sourceEntryId : false;

  function handleReverse() {
    if (!entry) return;
    reverseMutation.mutate(
      { id: entry.id, reason: reason.trim() || undefined },
      {
        onSuccess: (result) => {
          setConfirmOpen(false);
          setReason('');
          notify.notifySuccess(
            'Entry reversed',
            `${result.reversalOfOriginal.referenceNumber} was posted to reverse ${entry.referenceNumber}.`,
          );
          navigate(`/journal/${result.reversalOfOriginal.id}`);
        },
        // On failure the dialog stays open — its own `description` grows the
        // backend's error message (below) so the founder sees exactly why.
      },
    );
  }

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/journal">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Journal
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {entry && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-mono text-xl font-semibold text-foreground">
                    {entry.referenceNumber}
                  </h1>
                  <EntryTypeBadge type={entry.entryType} />
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatDateTime(entry.entryDate)} · posted {formatDateTime(entry.serverCreatedAt)}
                </p>
                {entry.reversalOfEntryId && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Reverses{' '}
                    <Link
                      to={`/journal/${entry.reversalOfEntryId}`}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      this entry
                    </Link>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to="/timeline">View in Timeline</Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setTraceOpen(true)}>
                  <ShieldCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Trace
                </Button>
                {canReverse && (
                  <Button variant="destructive" size="sm" onClick={() => setConfirmOpen(true)}>
                    <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Reverse
                  </Button>
                )}
              </div>
            </div>

            {entry.reason && <p className="text-sm text-foreground">{entry.reason}</p>}

            {canReverse && (
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="reverse-reason">Reason for reversal (optional)</Label>
                <Textarea
                  id="reverse-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why is this being reversed?"
                />
              </div>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ledger Lines</CardTitle>
              </CardHeader>
              <CardContent className="px-0 sm:px-6">
                <JournalLinesTable lines={entry.lines} />
              </CardContent>
            </Card>
          </div>
        )}
      </QueryBoundary>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open) reverseMutation.reset();
        }}
        title="Reverse this entry?"
        description={
          (entry
            ? `This posts a new REVERSAL entry that exactly cancels ${entry.referenceNumber}. The original entry is never edited or deleted (BR-02) — this is permanent and cannot itself be undone.`
            : '') +
          (reverseMutation.isError
            ? ` ${
                reverseMutation.error instanceof Error
                  ? reverseMutation.error.message
                  : 'Could not reverse this entry.'
              }`
            : '')
        }
        confirmLabel="Reverse entry"
        destructive
        loading={reverseMutation.isPending}
        onConfirm={handleReverse}
      />

      <TraceDialog
        entityType="journal-entry"
        entityId={traceOpen ? (entry?.id ?? null) : null}
        onOpenChange={setTraceOpen}
      />
    </div>
  );
}
