import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, Lock } from 'lucide-react';
import type { AccountType } from '@nfos/shared';
import { ApiError } from '@/api';
import type { AdjustmentProposalDto } from '@/api/endpoints/adjustments.js';
import { useMode } from '@/mode';
import { useAccounts } from '@/query/hooks/use-accounts.js';
import { useMoneyAccounts } from '@/query/hooks/use-money-accounts.js';
import {
  useAdjustmentProposals,
  useCollectAccruedRevenue,
  usePostAdjustment,
  useRecordAccruedExpense,
  useRecordAccruedRevenue,
  useSettleAccruedExpense,
  useSkipAdjustment,
} from '@/query/hooks/use-adjustments.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { EmptyState } from '@/components/empty-state.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';
import { formatDayRange } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * Adjusting Entries — PRD screen 54, FR-130…FR-136 and FR-141.
 *
 * ── What this screen is for ────────────────────────────────────────────
 *
 * The Adjustment Engine has been finished and tested for a while and had
 * no user interface at all, which meant two of its requirements were
 * satisfied in code and unmet in practice:
 *
 * - **FR-141** — the system *proposes* adjustments with computed amounts,
 *   and a person reviews, accepts or rejects each one before anything is
 *   posted. `GET /adjustments/proposals` computes; `POST
 *   /adjustments/schedules/:id/post` accepts ONE row. There is deliberately
 *   no "accept everything due" endpoint, because TR-ADJ-01 is exactly that
 *   nothing posts without review — so this screen has no bulk accept
 *   either. Adding one would defeat the rule the API is shaped around.
 * - **FR-135** — every adjusting entry states why it exists.
 *   `adjustment-service/explanations.ts` generates that sentence and
 *   nothing rendered it. It is rendered here, verbatim.
 *
 * ── A6: nothing on this screen is computed here ────────────────────────
 *
 * Every amount is the fixed-2dp string the engine produced, including the
 * rounding residual `rounding.ts` puts on the final period. The client
 * formats it and nothing else.
 *
 * ── Why this screen refuses in Simple mode ─────────────────────────────
 *
 * See `AccountingOnlyPanel` below. The short version: the two lines of a
 * proposed entry cannot be shown without naming which side is which, and
 * the account codes beside them are banned outright in Simple mode by
 * DD-01. §2.1's answer for a surface like this is to hide it rather than
 * paraphrase it, and §2.4's answer is the switch, one click away.
 */

/**
 * The refusal, for the screens in this workstream.
 *
 * `mode/accounting-only-route.tsx` already owns this pattern, but its
 * `AccountingOnlyNotice` copy is specific to a two-column statement ("it
 * lays every category out in the two-column form a bookkeeper checks"),
 * which is not what these screens are. That file belongs to another
 * workstream and is not edited here, so the pattern is followed with copy
 * that is true of this screen instead.
 *
 * Every word is checked by the V-01 guard, and that is why the panel never
 * names what it is refusing: naming it would leak the exact term the
 * refusal exists to keep off the screen.
 */
export function AccountingOnlyPanel({ what }: { what: string }) {
  const { setMode } = useMode();

  return (
    <div className="mx-auto max-w-xl p-6">
      <div className="rounded-lg border border-border bg-card p-6 text-center">
        <Lock className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-foreground">
          This one is written for bookkeepers
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{what}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          If you want to see it the way a bookkeeper does, switch how the app talks to you. You can
          switch back at any time and nothing about your figures changes.
        </p>
        <Button className="mt-4" onClick={() => setMode('ACCOUNTING')}>
          Show me the bookkeeping view
        </Button>
      </div>
    </div>
  );
}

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
 * amount is not offered because the engine computed it (F-43/F-44 division
 * plus `rounding.ts`'s residual) and there is no endpoint that would take a
 * different one. See the API-gap note in this workstream's report.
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
        {/* N-01/N-02: a money figure is right-aligned and tabular even
            when it stands alone, so a column of these cards still scans
            down the page. */}
        <p className="shrink-0 text-right text-base font-semibold tabular-nums text-foreground">
          {formatMoney(proposal.amount)}
        </p>
      </div>

      {/*
        FR-135, and the reason this screen exists. Rendered verbatim from
        `adjustment-service/explanations.ts` — never summarised, never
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
              post.mutate({
                scheduleId: proposal.scheduleId,
                entryDate: entryDate || undefined,
              })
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

/**
 * The FR-141 review list, for one period.
 *
 * Exported because the Period Close screen shows the same list for the
 * period being closed, and FR-141 belongs to both screens. One
 * implementation, rendered twice — a second copy on the close screen is
 * how the two would eventually disagree about what a proposal says.
 */
export function AdjustmentProposalList({
  periodStart,
  periodEnd,
}: {
  periodStart: string;
  periodEnd: string;
}) {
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

type AccrualKind =
  'ACCRUED_EXPENSE' | 'SETTLE_ACCRUED_EXPENSE' | 'ACCRUED_REVENUE' | 'COLLECT_ACCRUED_REVENUE';

/**
 * The four accrual actions differ only in which account the second line
 * touches, so they are one form with one changing picker rather than four
 * near-identical forms. Which side is which stays the API's business —
 * this form collects fields and renders the backend's answer (F-11).
 */
const ACCRUAL_KINDS: Record<
  AccrualKind,
  { label: string; targetLabel: string; targetKind: AccountType | 'MONEY'; hint: string }
> = {
  ACCRUED_EXPENSE: {
    label: 'Owed but not yet paid',
    targetLabel: 'Expense category',
    targetKind: 'EXPENSE',
    hint: 'An adjusting entry. Recognises a cost the period genuinely incurred, before any money moves.',
  },
  SETTLE_ACCRUED_EXPENSE: {
    label: 'Pay something previously owed',
    targetLabel: 'Money location',
    targetKind: 'MONEY',
    hint: 'Not an adjusting entry — this is the payment that takes the pair to zero.',
  },
  ACCRUED_REVENUE: {
    label: 'Earned but not yet billed',
    targetLabel: 'Revenue category',
    targetKind: 'REVENUE',
    hint: 'An adjusting entry. Recognises work the period genuinely delivered, before any money arrives.',
  },
  COLLECT_ACCRUED_REVENUE: {
    label: 'Collect something previously earned',
    targetLabel: 'Money location',
    targetKind: 'MONEY',
    hint: 'Not an adjusting entry — this is the receipt that takes the pair to zero.',
  },
};

function AccrualForm() {
  const [kind, setKind] = useState<AccrualKind>('ACCRUED_EXPENSE');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [targetId, setTargetId] = useState('');
  const [entryDate, setEntryDate] = useState('');

  const config = ACCRUAL_KINDS[kind];
  const wantsMoneyAccount = config.targetKind === 'MONEY';
  const accounts = useAccounts(wantsMoneyAccount ? undefined : (config.targetKind as AccountType));
  const moneyAccounts = useMoneyAccounts();

  const accruedExpense = useRecordAccruedExpense();
  const settleExpense = useSettleAccruedExpense();
  const accruedRevenue = useRecordAccruedRevenue();
  const collectRevenue = useCollectAccruedRevenue();
  const active =
    kind === 'ACCRUED_EXPENSE'
      ? accruedExpense
      : kind === 'SETTLE_ACCRUED_EXPENSE'
        ? settleExpense
        : kind === 'ACCRUED_REVENUE'
          ? accruedRevenue
          : collectRevenue;

  const options = wantsMoneyAccount
    ? (moneyAccounts.data ?? []).map((account) => ({ id: account.id, label: account.name }))
    : (accounts.data ?? []).map((account) => ({
        id: account.id,
        label: `${account.code} ${account.name}`,
      }));

  // F-09: submit is disabled only when the form is genuinely
  // un-submittable, and the reason is on screen beside it.
  const missing = !description.trim() || !amount.trim() || !targetId;

  function submit(event: FormEvent) {
    event.preventDefault();
    const shared = { description, amount, entryDate: entryDate || undefined };
    if (kind === 'ACCRUED_EXPENSE') {
      accruedExpense.mutate({ ...shared, expenseAccountId: targetId });
    } else if (kind === 'SETTLE_ACCRUED_EXPENSE') {
      settleExpense.mutate({ ...shared, moneyAccountId: targetId });
    } else if (kind === 'ACCRUED_REVENUE') {
      accruedRevenue.mutate({ ...shared, revenueAccountId: targetId });
    } else {
      collectRevenue.mutate({ ...shared, moneyAccountId: targetId });
    }
  }

  return (
    <form className="space-y-4 rounded-lg border border-border p-4" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="accrual-kind">What happened</Label>
          <Select
            id="accrual-kind"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as AccrualKind);
              setTargetId('');
            }}
          >
            {(Object.keys(ACCRUAL_KINDS) as AccrualKind[]).map((key) => (
              <option key={key} value={key}>
                {ACCRUAL_KINDS[key].label}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground">{config.hint}</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="accrual-target">{config.targetLabel}</Label>
          <Select
            id="accrual-target"
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
          >
            <option value="">Choose one</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="accrual-description">Description</Label>
          <Input
            id="accrual-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="August office rent"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="accrual-amount">Amount</Label>
          <Input
            id="accrual-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="52000.00"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="accrual-date">Entry date (optional)</Label>
          <Input
            id="accrual-date"
            type="date"
            value={entryDate}
            onChange={(event) => setEntryDate(event.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={missing || active.isPending}>
          Record it
        </Button>
        {missing && (
          <p className="text-xs text-muted-foreground">
            Fill in the description, the amount and the {config.targetLabel.toLowerCase()} first.
          </p>
        )}
      </div>

      <div aria-live="polite">
        {active.isSuccess && (
          <p className="text-sm text-foreground">
            Recorded as entry{' '}
            <Link
              to={`/journal/${active.data.journalEntryId}`}
              className="font-medium underline underline-offset-4"
            >
              {active.data.referenceNumber}
            </Link>
            {active.data.isAdjusting ? ' — an adjusting entry.' : '.'}
          </p>
        )}
      </div>

      {active.isError && (
        <Alert variant="destructive">
          <AlertTitle>Nothing was recorded</AlertTitle>
          <AlertDescription>{describeError(active.error)}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

export function AdjustmentsPage() {
  const { isAccounting } = useMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodStart = searchParams.get('periodStart') ?? firstOfCurrentMonthIso();
  const periodEnd = searchParams.get('periodEnd') ?? todayIso();

  function setPeriod(next: { periodStart?: string; periodEnd?: string }) {
    const params = new URLSearchParams(searchParams);
    params.set('periodStart', next.periodStart ?? periodStart);
    params.set('periodEnd', next.periodEnd ?? periodEnd);
    setSearchParams(params, { replace: true });
  }

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="It shows each side of a suggested correction against the categories it touches, and there is no plain-language version of that which would still be the same check." />
    );
  }

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Adjusting Entries</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Everything the engine says is due in this period, each with the amount it computed and one
          sentence about what would be wrong on your statements without it. Nothing here posts on
          its own — you accept or reject each one.
        </p>
      </div>

      <section className="space-y-4" aria-labelledby="proposals-heading">
        <h2 id="proposals-heading" className="text-lg font-semibold text-foreground">
          Due in this period
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-lg">
          <div className="space-y-1.5">
            <Label htmlFor="proposals-period-start">Period start</Label>
            <Input
              id="proposals-period-start"
              type="date"
              value={periodStart}
              onChange={(event) => setPeriod({ periodStart: event.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="proposals-period-end">Period end</Label>
            <Input
              id="proposals-period-end"
              type="date"
              value={periodEnd}
              onChange={(event) => setPeriod({ periodEnd: event.target.value })}
            />
          </div>
        </div>

        <AdjustmentProposalList periodStart={periodStart} periodEnd={periodEnd} />
      </section>

      <section className="space-y-4" aria-labelledby="accruals-heading">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="accruals-heading" className="text-lg font-semibold text-foreground">
            Accruals
          </h2>
          <Badge variant="outline">Recognised once, settled later</Badge>
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          An accrual has no schedule — it is recognised at period end and cleared when the money
          actually moves, so it is recorded here rather than proposed above.
        </p>
        <AccrualForm />
      </section>
    </div>
  );
}
