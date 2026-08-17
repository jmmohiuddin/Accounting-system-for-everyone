import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api';
import type { LoanScheduleDto } from '@/api/endpoints/loans.js';
import { useMode } from '@/mode';
import { useMoneyAccounts } from '@/query/hooks/use-money-accounts.js';
import {
  useAccrueLoanInterest,
  useArchiveLoan,
  useLoan,
  useLoanCurrentLongTermSplit,
  useRecordLoanRepayment,
} from '@/query/hooks/use-loans.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { ScheduleTable, type ScheduleRow } from '@/components/ui/schedule-table.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { todayIso } from '@/lib/current-month.js';
import { formatDay, formatDayLong } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';
import { AccountingOnlyPanel } from './adjustments-page.js';

/**
 * One loan — PRD screen 44, FR-134, and F-42 / AC-154 for the split.
 *
 * ── The current / long-term split, and why it is a server figure ───────
 *
 * A Balance Sheet does not show one loan balance; it shows the part due
 * within twelve months of the reporting date and the part due after, as
 * two separate lines. Which instalments fall on which side depends on the
 * reporting date, so the same loan splits differently on 31 March and on
 * 31 December — which is why the as-of date is a control here and why the
 * result is keyed by it in the cache.
 *
 * `outstandingPrincipal` is returned by the API rather than added up on
 * this screen, and that is not laziness: the two halves summing exactly to
 * the outstanding principal is the guarantee the endpoint makes, and a
 * client that re-derived it could show a total that disagreed with the
 * halves above it (A6).
 *
 * ── The schedule ───────────────────────────────────────────────────────
 *
 * `ScheduleTable` renders it, and a row's status is the engine's:
 * `POSTED` means the interest for that period has actually been accrued,
 * `SCHEDULED` means it is still a projection. There is no totals row —
 * total interest over the term is not on the wire, and a `null` there
 * would render "not meaningful", which would be false. Reported as a gap.
 *
 * ── Why this screen refuses in Simple mode ─────────────────────────────
 *
 * `prepaid-register-page.tsx` carries the whole argument: the schedule's
 * posted-vs-scheduled distinction is carried primarily by those two words,
 * and one of them is Tier 1.
 */

const SCHEDULE_COLUMNS = [
  { id: 'dueDate', label: 'Due', type: 'date' as const },
  { id: 'principalPortion', label: 'Principal', type: 'money' as const },
  { id: 'interestPortion', label: 'Interest', type: 'money' as const },
  { id: 'closingBalance', label: 'Still owed after', type: 'money' as const },
];

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Nothing was recorded.';
}

function toScheduleRows(schedule: LoanScheduleDto[]): ScheduleRow[] {
  return schedule.map((row) => ({
    id: row.id,
    // Same treatment as the adjustment schedules: a cancelled period says
    // so in its own label, because the primitive has only posted and
    // scheduled and filing a cancellation under "Scheduled" would tell a
    // reader it is still coming.
    periodLabel:
      row.status === 'SKIPPED'
        ? `Instalment ${row.periodNumber} — cancelled`
        : `Instalment ${row.periodNumber}`,
    status: row.status === 'POSTED' ? 'posted' : 'scheduled',
    ...(row.postedAt ? { postedLabel: formatDay(row.postedAt) } : {}),
    values: {
      dueDate: formatDay(row.dueDate),
      principalPortion: row.principalPortion,
      interestPortion: row.interestPortion,
      closingBalance: row.closingBalance,
    },
  }));
}

function CurrentLongTermSplit({ loanId }: { loanId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const asOfDate = searchParams.get('asOf') ?? todayIso();
  const split = useLoanCurrentLongTermSplit(loanId, asOfDate);

  return (
    <section className="space-y-3" aria-labelledby="split-heading">
      <div>
        <h2 id="split-heading" className="text-lg font-semibold text-foreground">
          Current and long-term split
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          The two figures the Balance Sheet presents: what falls due within twelve months of the
          date below, and what falls due after it.
        </p>
      </div>

      <div className="space-y-1.5 sm:max-w-xs">
        <Label htmlFor="split-as-of">As at</Label>
        <Input
          id="split-as-of"
          type="date"
          value={asOfDate}
          onChange={(event) => {
            const params = new URLSearchParams(searchParams);
            params.set('asOf', event.target.value);
            setSearchParams(params, { replace: true });
          }}
        />
      </div>

      <QueryBoundary isLoading={split.isLoading} isError={split.isError} error={split.error}>
        {split.data && (
          <table className="w-full max-w-lg border-collapse text-sm">
            <caption className="mt-2 text-left text-xs text-muted-foreground">
              Outstanding principal on this loan at {formatDayLong(split.data.asOfDate)}, split by
              when it falls due.
            </caption>
            <tbody>
              <tr className="border-b border-border">
                <th scope="row" className="py-2 text-left font-normal text-muted-foreground">
                  Due within twelve months
                </th>
                <td className="py-2 text-right tabular-nums text-foreground">
                  {formatMoney(split.data.currentPortion)}
                </td>
              </tr>
              <tr className="border-b border-border">
                <th scope="row" className="py-2 text-left font-normal text-muted-foreground">
                  Due after twelve months
                </th>
                <td className="py-2 text-right tabular-nums text-foreground">
                  {formatMoney(split.data.longTermPortion)}
                </td>
              </tr>
            </tbody>
            <tfoot>
              {/* T-04: 1.5px rule above the total, double rule below it. */}
              <tr className="border-t-2 border-foreground">
                <th
                  scope="row"
                  className="border-b-4 border-double border-foreground py-2 text-left font-semibold text-foreground"
                >
                  Still owed
                </th>
                <td className="border-b-4 border-double border-foreground py-2 text-right font-semibold tabular-nums text-foreground">
                  {formatMoney(split.data.outstandingPrincipal)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </QueryBoundary>
    </section>
  );
}

function AccrueInterestForm({ loanId }: { loanId: string }) {
  const [periodEnd, setPeriodEnd] = useState(todayIso());
  const accrue = useAccrueLoanInterest(loanId);

  return (
    <form
      className="space-y-3 rounded-lg border border-border p-4"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!periodEnd) return;
        accrue.mutate(periodEnd);
      }}
    >
      <div>
        <h3 className="text-sm font-medium text-foreground">Accrue a period&apos;s interest</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Recognises the earliest period due at or before the date below. Running it twice for the
          same period never records it twice.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="accrue-period-end">Up to and including</Label>
          <Input
            id="accrue-period-end"
            type="date"
            value={periodEnd}
            onChange={(event) => setPeriodEnd(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={!periodEnd || accrue.isPending}>
          Accrue it
        </Button>
      </div>

      <div aria-live="polite">
        {accrue.isSuccess && (
          <p className="text-sm text-foreground">
            {accrue.data.accrued
              ? `Instalment ${accrue.data.accrued.periodNumber} accrued — ${formatMoney(
                  accrue.data.accrued.interestPortion,
                )} of interest. ${accrue.data.remaining} period(s) left to accrue.`
              : `Nothing was due at that date. ${accrue.data.remaining} period(s) left to accrue.`}
          </p>
        )}
      </div>

      {accrue.isError && (
        <Alert variant="destructive">
          <AlertTitle>Nothing was recorded</AlertTitle>
          <AlertDescription>{describeError(accrue.error)}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

function RepaymentForm({ loanId }: { loanId: string }) {
  const [principalAmount, setPrincipalAmount] = useState('');
  const [interestAmount, setInterestAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [note, setNote] = useState('');

  const moneyAccounts = useMoneyAccounts();
  const repay = useRecordLoanRepayment(loanId);

  const missing = !principalAmount.trim() || !interestAmount.trim() || !moneyAccountId;

  return (
    <form
      className="space-y-4 rounded-lg border border-border p-4"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (missing) return;
        repay.mutate({
          principalAmount,
          interestAmount,
          moneyAccountId,
          ...(entryDate ? { entryDate } : {}),
          ...(note.trim() ? { note } : {}),
        });
      }}
    >
      <div>
        <h3 className="text-sm font-medium text-foreground">Record a repayment</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          The two halves are recorded separately because they mean different things: principal
          reduces what is owed, interest is the cost of having borrowed it. Either may be zero.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="repay-principal">Principal paid</Label>
          <Input
            id="repay-principal"
            inputMode="decimal"
            value={principalAmount}
            onChange={(event) => setPrincipalAmount(event.target.value)}
            placeholder="40000.00"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="repay-interest">Interest paid</Label>
          <Input
            id="repay-interest"
            inputMode="decimal"
            value={interestAmount}
            onChange={(event) => setInterestAmount(event.target.value)}
            placeholder="5000.00"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="repay-money-account">Paid from</Label>
          <Select
            id="repay-money-account"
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
        <div className="space-y-1.5">
          <Label htmlFor="repay-date">Entry date (optional)</Label>
          <Input
            id="repay-date"
            type="date"
            value={entryDate}
            onChange={(event) => setEntryDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="repay-note">Note (optional)</Label>
          <Input
            id="repay-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="September instalment"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={missing || repay.isPending}>
          Record the repayment
        </Button>
        {missing && (
          <p className="text-xs text-muted-foreground">
            Both amounts and the money location are needed before this can be recorded.
          </p>
        )}
      </div>

      <div aria-live="polite">
        {repay.isSuccess && (
          <p className="text-sm text-foreground">
            Recorded as entry{' '}
            <Link
              to={`/journal/${repay.data.entryId}`}
              className="font-medium underline underline-offset-4"
            >
              {repay.data.referenceNumber}
            </Link>
            .
          </p>
        )}
      </div>

      {repay.isError && (
        <Alert variant="destructive">
          <AlertTitle>Nothing was recorded</AlertTitle>
          <AlertDescription>{describeError(repay.error)}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

export function LoanDetailPage() {
  const { isAccounting } = useMode();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const loan = useLoan(id);
  const archive = useArchiveLoan();

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="It shows a repayment plan instalment by instalment, and each row has to say whether it has actually been recorded yet or is still only planned — which this version can only say in bookkeeping words." />
    );
  }

  return (
    <div className="space-y-8 p-6">
      <QueryBoundary isLoading={loan.isLoading} isError={loan.isError} error={loan.error}>
        {loan.data && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <Link
                  to="/loans"
                  className="text-sm text-muted-foreground underline-offset-4 hover:underline"
                >
                  Back to loans
                </Link>
                <h1 className="mt-1 text-2xl font-semibold text-foreground">
                  {loan.data.lenderName}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatMoney(loan.data.principal)} borrowed on{' '}
                  {formatDayLong(loan.data.startDate)}, over {loan.data.termMonths} months, at an
                  annual rate of {loan.data.interestRate} (a decimal fraction — 0.12 is 12%).
                </p>
                {loan.data.drawdownJournalEntryId && (
                  <p className="mt-1 text-sm">
                    <Link
                      to={`/journal/${loan.data.drawdownJournalEntryId}`}
                      className="underline underline-offset-4"
                    >
                      Open the drawdown entry
                    </Link>
                  </p>
                )}
              </div>
              {!loan.data.archivedAt && (
                <Button
                  variant="outline"
                  onClick={() =>
                    archive.mutate(loan.data.id, { onSuccess: () => navigate('/loans') })
                  }
                  disabled={archive.isPending}
                >
                  Archive this loan
                </Button>
              )}
            </div>

            {loan.data.archivedAt && (
              <Alert variant="warning">
                <AlertTitle>Archived</AlertTitle>
                <AlertDescription>
                  Archived {formatDayLong(loan.data.archivedAt)}. Nothing has been deleted — every
                  entry it produced is still in the books.
                </AlertDescription>
              </Alert>
            )}

            <CurrentLongTermSplit loanId={loan.data.id} />

            <section className="space-y-3" aria-labelledby="loan-schedule-heading">
              <h2 id="loan-schedule-heading" className="text-lg font-semibold text-foreground">
                Repayment schedule
              </h2>
              <ScheduleTable
                caption={`Repayment and interest schedule for the ${loan.data.lenderName} loan.`}
                summary="Interest is recognised period by period. Only a period whose interest has actually been recorded has an entry to open."
                periodLabel="Instalment"
                columns={SCHEDULE_COLUMNS}
                rows={toScheduleRows(loan.data.schedule)}
              />
            </section>

            <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <AccrueInterestForm loanId={loan.data.id} />
              <RepaymentForm loanId={loan.data.id} />
            </section>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
