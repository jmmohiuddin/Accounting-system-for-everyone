import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { ApiError } from '@/api';
import type { AdjustmentProposalDto } from '@/api/endpoints/adjustments.js';
import { useAdjustmentProposals, usePostAdjustment, useSkipAdjustment } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { EmptyState } from '@/components/empty-state.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { formatDayRange } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * FR-141 — the review list: every adjustment DUE in a period, each with
 * the amount the engine computed and one sentence about what would be
 * wrong without it, to accept or reject one at a time.
 *
 * ── Why this is a component and not part of a page ─────────────────────
 *
 * Two screens show it: Adjusting Entries (PRD 54) for a period the user
 * picks, and Period Close (PRD 55) for the period being closed. FR-141
 * belongs to both, and a close that skips the adjustments due in its
 * period closes the wrong numbers — so it genuinely has to appear in both
 * places. One implementation rendered twice; two copies is how the two
 * screens would eventually come to disagree about what a proposal says.
 *
 * ── No bulk accept, and that is the design ─────────────────────────────
 *
 * The API deliberately has no "post everything due" endpoint. TR-ADJ-01 is
 * that nothing posts without review, and a select-all button here would
 * defeat the rule the whole module is shaped around. Each card carries its
 * own Accept and Reject.
 *
 * ── A6: nothing here is computed ───────────────────────────────────────
 *
 * Every amount is the fixed-2dp string the engine produced, including the
 * residual `rounding.ts` puts on the final period so the parts sum exactly
 * to the whole. This component formats and does not calculate.
 */

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Nothing was recorded.';
}

/**
 * One proposed adjustment: the amount, the two lines it would produce,
 * and — the point of the whole card — the sentence saying what would be
 * misstated without it.
 *
 * Accept and Reject are separate, deliberate buttons. The entry date is
 * offered because it is the one field the API accepts on acceptance; the
 * amount is not, because the engine computed it and there is no endpoint
 * that would take a different one. FR-141's "edit" therefore cannot be
 * built yet — recorded as a required endpoint, and deliberately not faked
 * with a client-side override, which would put the computation back on
 * this side of the wire (A6).
 */
function ProposalCard({ proposal }: { proposal: AdjustmentProposalDto }) {
  const [entryDate, setEntryDate] = useState('');
  const post = usePostAdjustment();
  const skip = useSkipAdjustment();
  const dateFieldId = `proposal-date-${proposal.scheduleId}`;

  const posted = post.isSuccess;
  const rejected = skip.isSuccess;

  return (
    <li className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{proposal.description}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Period {proposal.periodNumber} ·{' '}
            {formatDayRange(proposal.periodStart, proposal.periodEnd)}
          </p>
        </div>
        {/* N-01/N-02: a money figure is right-aligned and tabular even when
            it stands alone, so a column of these cards still scans down the
            page. */}
        <p className="shrink-0 text-right text-base font-semibold tabular-nums text-foreground">
          {formatMoney(proposal.amount)}
        </p>
      </div>

      {/*
        FR-135, and the reason this list exists at all. Rendered verbatim
        from `adjustment-service/explanations.ts` — never summarised, never
        truncated, never behind a "why?" disclosure. A proposal a founder
        cannot evaluate is a rubber stamp, and a rubber stamp is not the
        review TR-ADJ-01 requires.
      */}
      <p className="mt-3 rounded-md bg-muted/50 p-3 text-sm text-foreground">
        {proposal.explanation}
      </p>

      <table className="mt-3 w-full border-collapse text-sm">
        <caption className="sr-only">
          The two lines this adjustment would produce for {proposal.description}
        </caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="py-1 text-left text-xs font-semibold text-muted-foreground">
              Side
            </th>
            <th scope="col" className="py-1 text-left text-xs font-semibold text-muted-foreground">
              Category
            </th>
            <th scope="col" className="py-1 text-right text-xs font-semibold text-muted-foreground">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['Debit', proposal.debit],
              ['Credit', proposal.credit],
            ] as const
          ).map(([side, line]) => (
            <tr key={side} className="border-b border-border">
              <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">
                {side}
              </th>
              <td className="py-1.5 text-foreground">
                {line.accountCode} {line.accountName}
              </td>
              <td className="py-1.5 text-right tabular-nums text-foreground">
                {formatMoney(line.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {!posted && !rejected && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={dateFieldId}>Entry date (optional)</Label>
            <Input
              id={dateFieldId}
              type="date"
              value={entryDate}
              onChange={(event) => setEntryDate(event.target.value)}
            />
            {/* F-08: the derived default is shown, not asked for. */}
            <p className="text-xs text-muted-foreground">
              Left blank, the engine dates it the last day of the period above.
            </p>
          </div>
          <Button
            onClick={() =>
              post.mutate({ scheduleId: proposal.scheduleId, entryDate: entryDate || undefined })
            }
            disabled={post.isPending || skip.isPending}
          >
            Accept and post
          </Button>
          <Button
            variant="outline"
            onClick={() => skip.mutate(proposal.scheduleId)}
            disabled={post.isPending || skip.isPending}
          >
            Reject
          </Button>
        </div>
      )}

      {/* A-07: the outcome of an async action is announced, not just drawn. */}
      <div aria-live="polite">
        {posted && (
          <p className="mt-3 text-sm text-foreground">
            {/* TR-JOB-01. "Already done" and "just done" are different
                facts, and the API distinguishes them precisely so a
                resubmit does not report a second posting that never
                happened. */}
            {post.data.alreadyPosted
              ? 'This one had already been posted, as entry '
              : 'Posted as entry '}
            <Link
              to={`/journal/${post.data.journalEntryId}`}
              className="font-medium underline underline-offset-4"
            >
              {post.data.referenceNumber}
            </Link>
            .
          </p>
        )}
        {rejected && (
          <p className="mt-3 text-sm text-muted-foreground">
            Rejected. The schedule row is cancelled, not deleted — the plan stays readable.
          </p>
        )}
      </div>

      {(post.isError || skip.isError) && (
        <Alert variant="destructive" className="mt-3">
          <AlertTitle>Nothing was recorded</AlertTitle>
          <AlertDescription>{describeError(post.error ?? skip.error)}</AlertDescription>
        </Alert>
      )}
    </li>
  );
}

export interface AdjustmentProposalListProps {
  /** `YYYY-MM-DD`. */
  periodStart: string;
  /** `YYYY-MM-DD`. */
  periodEnd: string;
}

export function AdjustmentProposalList({ periodStart, periodEnd }: AdjustmentProposalListProps) {
  const { data, isLoading, isError, error } = useAdjustmentProposals(periodStart, periodEnd);

  return (
    <QueryBoundary
      isLoading={isLoading}
      isError={isError}
      error={error}
      loadingFallback={
        <div className="space-y-3" role="status" aria-label="Loading proposed adjustments">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      }
    >
      {data && data.length === 0 && (
        <EmptyState
          icon={ClipboardCheck}
          title="Nothing is due in this period"
          description="When a prepaid item or a deferred revenue item has a period falling in this window, its proposed entry appears here for you to accept or reject."
        />
      )}
      {data && data.length > 0 && (
        <ul className="space-y-3">
          {data.map((proposal) => (
            <ProposalCard key={proposal.scheduleId} proposal={proposal} />
          ))}
        </ul>
      )}
    </QueryBoundary>
  );
}
