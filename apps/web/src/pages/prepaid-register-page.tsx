import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { ApiError } from '@/api';
import type { AdjustmentScheduleDto } from '@/api/endpoints/adjustments.js';
import { useMode } from '@/mode';
import { useAccounts } from '@/query/hooks/use-accounts.js';
import { useMoneyAccounts } from '@/query/hooks/use-money-accounts.js';
import {
  useAdjustmentSchedule,
  useCreatePrepaidItem,
  usePrepaidItems,
} from '@/query/hooks/use-adjustments.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { EmptyState } from '@/components/empty-state.js';
import { ScheduleTable, type ScheduleRow } from '@/components/ui/schedule-table.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatDay, formatDayRange } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';
import { AccountingOnlyPanel } from './adjustments-page.js';

/**
 * Prepaid register — PRD screen 45, F-43 / AC-090.
 *
 * Money paid before the benefit is received is an ASSET, released into
 * expense one period at a time. Recording one here posts the payment AND
 * writes the whole release plan atomically, so the plan can never disagree
 * with the entry that created it.
 *
 * ── A6: nothing on this screen is computed here ────────────────────────
 *
 * The per-period amount is the engine's, including the rounding residual
 * `rounding.ts` puts on the final period so the twelve parts sum exactly to
 * the whole. This screen never divides a total by a period count — if it
 * did, its arithmetic and the engine's would eventually disagree by a
 * paisa, on a schedule whose entire purpose is that they cannot.
 *
 * Note there is no totals row under the schedule, on purpose. The API does
 * not return a schedule total, and the item's own `totalAmount` is not the
 * same figure once a period has been cancelled — so the total is stated
 * where it is true, as the item's amount above the table, rather than
 * implied under a column it may not match.
 *
 * ── Why this screen refuses in Simple mode ─────────────────────────────
 *
 * §13.2 has a Simple word for this register ("Money you paid ahead") and
 * the register itself would read fine, but the schedule under it will not:
 * `ScheduleTable` distinguishes fact from projection with the words
 * "Posted" and "Scheduled", and *posted* is a Tier 1 term banned outright
 * in Simple mode (§13.3). Those words are the primary carrier of the
 * distinction — the one that survives on a black-and-white printout — so
 * they cannot simply be swapped out from here without weakening the
 * component's own guarantee. Making them mode-aware belongs to the design
 * system, and until it happens this screen refuses honestly rather than
 * shipping a Tier 1 leak. Flagged in this workstream's report.
 */

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Nothing was recorded.';
}

/**
 * A schedule row, in the shape `ScheduleTable` takes.
 *
 * `SKIPPED` has no row status of its own in the primitive — it has only
 * posted and scheduled — and folding a cancelled period into "Scheduled"
 * would tell a reader it is still coming. So the word *cancelled* goes in
 * the row's own label, where it is read rather than inferred, and the row
 * stays in the table because DL-01 keeps a cancelled plan visible rather
 * than deleting it.
 */
export function toScheduleRows(schedule: AdjustmentScheduleDto[]): ScheduleRow[] {
  return schedule.map((row) => ({
    id: row.id,
    periodLabel:
      row.status === 'SKIPPED'
        ? `Period ${row.periodNumber} — cancelled`
        : `Period ${row.periodNumber}`,
    status: row.status === 'POSTED' ? 'posted' : 'scheduled',
    ...(row.postedAt ? { postedLabel: formatDay(row.postedAt) } : {}),
    values: {
      window: formatDayRange(row.periodStart, row.periodEnd),
      amount: row.amount,
    },
  }));
}

export const SCHEDULE_COLUMNS = [
  { id: 'window', label: 'Covers', type: 'date' as const },
  { id: 'amount', label: 'Amount', type: 'money' as const },
];

function CreatePrepaidForm() {
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [coverageStart, setCoverageStart] = useState('');
  const [coverageEnd, setCoverageEnd] = useState('');
  const [periodCount, setPeriodCount] = useState('12');
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');

  const expenseAccounts = useAccounts('EXPENSE');
  const moneyAccounts = useMoneyAccounts();
  const create = useCreatePrepaidItem();

  const periods = Number(periodCount);
  const missing =
    !description.trim() ||
    !totalAmount.trim() ||
    !coverageStart ||
    !coverageEnd ||
    !Number.isInteger(periods) ||
    periods < 1 ||
    !expenseAccountId ||
    !moneyAccountId;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (missing) return;
    create.mutate(
      {
        description,
        totalAmount,
        coverageStart,
        coverageEnd,
        periodCount: periods,
        expenseAccountId,
        moneyAccountId,
      },
      {
        onSuccess: () => {
          setDescription('');
          setTotalAmount('');
        },
      },
    );
  }

  return (
    <form className="space-y-4 rounded-lg border border-border p-4" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-description">What was paid for</Label>
          <Input
            id="prepaid-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Twelve months of office insurance"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-amount">Total paid</Label>
          <Input
            id="prepaid-amount"
            inputMode="decimal"
            value={totalAmount}
            onChange={(event) => setTotalAmount(event.target.value)}
            placeholder="120000.00"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-periods">Number of periods</Label>
          <Input
            id="prepaid-periods"
            inputMode="numeric"
            value={periodCount}
            onChange={(event) => setPeriodCount(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            The engine divides the total across these and puts any rounding difference on the last
            one.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-coverage-start">Cover starts</Label>
          <Input
            id="prepaid-coverage-start"
            type="date"
            value={coverageStart}
            onChange={(event) => setCoverageStart(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-coverage-end">Cover ends</Label>
          <Input
            id="prepaid-coverage-end"
            type="date"
            value={coverageEnd}
            onChange={(event) => setCoverageEnd(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-expense-account">Expense category it becomes</Label>
          <Select
            id="prepaid-expense-account"
            value={expenseAccountId}
            onChange={(event) => setExpenseAccountId(event.target.value)}
          >
            <option value="">Choose one</option>
            {(expenseAccounts.data ?? []).map((account) => (
              <option key={account.id} value={account.id}>
                {account.code} {account.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="prepaid-money-account">Paid from</Label>
          <Select
            id="prepaid-money-account"
            value={moneyAccountId}
            onChange={(event) => setMoneyAccountId(event.target.value)}
          >
            <option value="">Choose one</option>
            {(moneyAccounts.data ?? []).map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={missing || create.isPending}>
          Record it
        </Button>
        {/* F-09: disabled, and the reason is beside it rather than left
            for the user to work out. */}
        {missing && (
          <p className="text-xs text-muted-foreground">
            Every field above is needed before this can be recorded.
          </p>
        )}
      </div>

      <div aria-live="polite">
        {create.isSuccess && (
          <p className="text-sm text-foreground">
            Recorded, with a {create.data.schedule.length}-period release plan, as entry{' '}
            <Link
              to={`/journal/${create.data.sourceJournalEntryId}`}
              className="font-medium underline underline-offset-4"
            >
              {create.data.sourceReferenceNumber}
            </Link>
            .
          </p>
        )}
      </div>

      {create.isError && (
        <Alert variant="destructive">
          <AlertTitle>Nothing was recorded</AlertTitle>
          <AlertDescription>{describeError(create.error)}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

function PrepaidSchedule({ itemId, caption }: { itemId: string; caption: string }) {
  const schedule = useAdjustmentSchedule('PREPAID_EXPENSE', itemId);

  return (
    <ScheduleTable
      caption={caption}
      summary="Each period releases part of what was paid ahead into the expense category. Only a posted period has an entry to open."
      periodLabel="Period"
      columns={SCHEDULE_COLUMNS}
      rows={toScheduleRows(schedule.data ?? [])}
      loading={schedule.isLoading}
      error={schedule.isError ? describeError(schedule.error) : undefined}
    />
  );
}

export function PrepaidRegisterPage() {
  const { isAccounting } = useMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const items = usePrepaidItems();

  const selectedId = searchParams.get('itemId');
  const selected = items.data?.find((item) => item.id === selectedId) ?? null;

  function select(itemId: string) {
    const params = new URLSearchParams(searchParams);
    params.set('itemId', itemId);
    setSearchParams(params, { replace: true });
  }

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="It shows a release plan period by period, and each row has to say whether it has actually been recorded yet or is still only planned — which this version can only say in bookkeeping words." />
    );
  }

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Prepaid Expenses</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Money paid before the benefit is received. Until it is used up it is something the
          business still owns, so it is released into the expense category one period at a time
          rather than charged all at once.
        </p>
      </div>

      <QueryBoundary isLoading={items.isLoading} isError={items.isError} error={items.error}>
        {items.data && items.data.length === 0 && (
          <EmptyState
            icon={CalendarClock}
            title="Nothing paid ahead yet"
            description="Record an insurance premium, a year of rent or a software licence paid up front, and its release plan is written at the same time."
          />
        )}

        {/* A-06: a real caption. `numeric` is marked explicitly on the money
            and quantity columns because the primitive offers it rather than
            inferring it — a money column and a reference number look
            identical to a heuristic and want opposite treatment. */}
        {items.data && items.data.length > 0 && (
          <Table
            caption="Everything paid ahead, with the period it covers and what it cost."
            stickyHeader
          >
            <TableHeader>
              <TableRow>
                <TableHead>What was paid for</TableHead>
                <TableHead>Cover</TableHead>
                <TableHead numeric>Periods</TableHead>
                <TableHead numeric>Total paid</TableHead>
                <TableHead numeric>Schedule</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.data.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.description}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDayRange(item.coverageStart, item.coverageEnd)}
                  </TableCell>
                  <TableCell numeric className="text-muted-foreground">
                    {item.periodCount}
                  </TableCell>
                  <TableCell numeric>{formatMoney(item.totalAmount)}</TableCell>
                  <TableCell numeric>
                    <Button variant="outline" size="sm" onClick={() => select(item.id)}>
                      Show schedule
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      {selected && (
        <section className="space-y-3" aria-labelledby="prepaid-schedule-heading">
          <div>
            <h2 id="prepaid-schedule-heading" className="text-lg font-semibold text-foreground">
              {selected.description}
            </h2>
            <p className="text-sm text-muted-foreground">
              {formatMoney(selected.totalAmount)} over {selected.periodCount} periods,{' '}
              {formatDayRange(selected.coverageStart, selected.coverageEnd)}.
            </p>
          </div>
          <PrepaidSchedule
            key={selected.id}
            itemId={selected.id}
            caption={`Release plan for ${selected.description}.`}
          />
        </section>
      )}

      <section className="space-y-3" aria-labelledby="prepaid-create-heading">
        <h2 id="prepaid-create-heading" className="text-lg font-semibold text-foreground">
          Record something paid ahead
        </h2>
        <CreatePrepaidForm />
      </section>
    </div>
  );
}
