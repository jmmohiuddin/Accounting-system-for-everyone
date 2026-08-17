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
import { useIsSimpleMode } from '@/components/learning';
import { useNotify } from '@/providers';

/**
 * One entry, line by line — the destination of "See the bookkeeping detail"
 * on the Consequence Panel, and therefore a screen a Simple-mode reader
 * reaches by design rather than by accident (CP-03).
 *
 * That is why every fixed string here is written twice. V-01 bans Tier 1
 * vocabulary *everywhere* in Simple mode, and the words this page used to
 * reach for — "Ledger Lines", "posted", "reversal", "Back to Journal" — are
 * four of the fourteen. §13.3 is explicit that the fix is two whole labels
 * rather than a term substituted into one sentence: doing the latter here
 * previously produced "View full what we recorded".
 *
 * Note what is NOT translated. The reversal is still a reversal: it posts a
 * new entry that cancels the original, the original is never edited, and both
 * stay on the record. Only the wording changes with the mode (M-02) — a mode
 * that could change what an action does would be a lie rather than a
 * simplification.
 */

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
    <div className="space-y-2" role="status" aria-label="Loading this record">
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
  const isSimple = useIsSimpleMode();
  const { data: entry, isLoading, isError, error } = useJournalEntry(id);
  const reverseMutation = useReverseJournalEntry();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [traceOpen, setTraceOpen] = useState(false);

  /**
   * The three cases the backend refuses, mirrored here so the control is
   * absent rather than offered-and-rejected. Two are the service's own
   * `ValidationError`s (a correction cannot itself be corrected, BR-02; a
   * profit-split entry is corrected through the entry it came from, BR-26).
   *
   * The third is `reversedByEntryId`, and it was NOT checkable until the
   * field started reaching the client: `journal_entries.reversal_of_entry_id`
   * is UNIQUE, so a second reversal of the same entry fails on the
   * constraint rather than on a rule, which surfaces as an unrecognised
   * database error. Now that the entry says it has already been corrected,
   * offering the button again would be offering an action guaranteed to
   * fail — and the link above already tells the reader where the correction
   * is.
   */
  const canReverse = entry
    ? entry.entryType !== 'REVERSAL' && !entry.sourceEntryId && !entry.reversedByEntryId
    : false;

  function handleReverse() {
    if (!entry) return;
    reverseMutation.mutate(
      { id: entry.id, reason: reason.trim() || undefined },
      {
        onSuccess: (result) => {
          setConfirmOpen(false);
          setReason('');
          notify.notifySuccess(
            isSimple ? 'Correction recorded' : 'Entry reversed',
            isSimple
              ? `${result.reversalOfOriginal.referenceNumber} cancels out ${entry.referenceNumber}. Both stay on the record.`
              : `${result.reversalOfOriginal.referenceNumber} was posted to reverse ${entry.referenceNumber}.`,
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
          {isSimple ? 'Back to what you have recorded' : 'Back to Journal'}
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
                  {isSimple
                    ? `Dated ${formatDateTime(entry.entryDate)} · recorded ${formatDateTime(entry.serverCreatedAt)}`
                    : `${formatDateTime(entry.entryDate)} · posted ${formatDateTime(entry.serverCreatedAt)}`}
                </p>
                {entry.reversalOfEntryId && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {isSimple ? 'Corrects' : 'Reverses'}{' '}
                    <Link
                      to={`/journal/${entry.reversalOfEntryId}`}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      this entry
                    </Link>
                  </p>
                )}
                {/*
                 * FR-42, the other direction. The database link only points
                 * one way — the reversing row carries `reversalOfEntryId` —
                 * so an entry could say what it corrects and never say that
                 * it HAD been corrected. `reversedByEntryId` closes that,
                 * and it is worth stating plainly here: a reader looking at
                 * an entry that has since been cancelled out needs to know
                 * before they act on the figures in front of them.
                 */}
                {entry.reversedByEntryId && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {isSimple ? 'Already corrected by' : 'Already reversed by'}{' '}
                    <Link
                      to={`/journal/${entry.reversedByEntryId}`}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      {isSimple ? 'this correction' : 'this entry'}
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
                  // Not `destructive`: a correction destroys nothing (CP-04).
                  // The original entry survives it untouched, and colouring the
                  // control like a delete would say otherwise.
                  <Button variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
                    <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    {isSimple ? 'Undo with a correction' : 'Reverse'}
                  </Button>
                )}
              </div>
            </div>

            {entry.reason && <p className="text-sm text-foreground">{entry.reason}</p>}

            {canReverse && (
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="reverse-reason">
                  {isSimple
                    ? 'Why are you undoing this? (optional)'
                    : 'Reason for reversal (optional)'}
                </Label>
                <Textarea
                  id="reverse-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={isSimple ? 'Wrong amount' : 'Why is this being reversed?'}
                />
              </div>
            )}

            <Card>
              <CardHeader>
                <CardTitle>{isSimple ? 'Everything this changed' : 'Ledger Lines'}</CardTitle>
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
        title={isSimple ? 'Undo this?' : 'Reverse this entry?'}
        description={
          (entry
            ? isSimple
              ? `Nothing is deleted. We record a correction that cancels ${entry.referenceNumber} out, so both it and the correction stay on the record — that is what makes your books trustworthy. The correction is permanent and cannot itself be undone.`
              : `This posts a new reversal entry that exactly cancels ${entry.referenceNumber}. The original entry is never edited or deleted — this is permanent and cannot itself be undone.`
            : '') +
          (reverseMutation.isError
            ? ` ${
                reverseMutation.error instanceof Error
                  ? reverseMutation.error.message
                  : 'Could not reverse this entry.'
              }`
            : '')
        }
        confirmLabel={isSimple ? 'Record the correction' : 'Reverse entry'}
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
