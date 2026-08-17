import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Landmark } from 'lucide-react';
import { ApiError } from '@/api';
import { useMode } from '@/mode';
import { useMoneyAccounts } from '@/query/hooks/use-money-accounts.js';
import { useCreateLoan, useLoans } from '@/query/hooks/use-loans.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { EmptyState } from '@/components/empty-state.js';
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
import { formatDay } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';
import { AccountingOnlyPanel } from './adjustments-page.js';

/**
 * Loan register — PRD screen 43, FR-134.
 *
 * Recording a drawdown here posts the money in and the obligation out
 * atomically, and generates the whole repayment schedule with it, so the
 * plan can never disagree with the entry that created it.
 *
 * ── The interest rate is shown as the API sends it ─────────────────────
 *
 * `interestRate` arrives as a decimal fraction at six places —
 * `'0.120000'` is 12% a year. Turning that into "12.0%" means multiplying
 * by 100, and principle A6 puts every financial computation on the server:
 * a rate multiplies money, so it inherits money's rules. There is no
 * display-ready percentage on the wire today, so the fraction is shown
 * with a label that says what it is rather than quietly converted here.
 * Reported as an API gap — `LoanDto` should carry a display string, the
 * same way statement figures already carry `display` beside `value`.
 *
 * ── Why this screen refuses in Simple mode ─────────────────────────────
 *
 * The list itself would read fine in plain language, but its only useful
 * destination is the loan's schedule, and that screen cannot be shown in
 * Simple mode yet — see `prepaid-register-page.tsx` for the whole
 * argument. A register whose every row leads somewhere the reader is then
 * refused is worse than one honest refusal at the door.
 */

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Nothing was recorded.';
}

function CreateLoanForm() {
  const [lenderName, setLenderName] = useState('');
  const [principal, setPrincipal] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [termMonths, setTermMonths] = useState('12');
  const [moneyAccountId, setMoneyAccountId] = useState('');

  const moneyAccounts = useMoneyAccounts();
  const create = useCreateLoan();

  const term = Number(termMonths);
  const missing =
    !lenderName.trim() ||
    !principal.trim() ||
    !interestRate.trim() ||
    !startDate ||
    !Number.isInteger(term) ||
    term < 1 ||
    !moneyAccountId;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (missing) return;
    create.mutate(
      { lenderName, principal, interestRate, startDate, termMonths: term, moneyAccountId },
      {
        onSuccess: () => {
          setLenderName('');
          setPrincipal('');
        },
      },
    );
  }

  return (
    <form className="space-y-4 rounded-lg border border-border p-4" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="loan-lender">Lender</Label>
          <Input
            id="loan-lender"
            value={lenderName}
            onChange={(event) => setLenderName(event.target.value)}
            placeholder="City Bank"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="loan-principal">Amount borrowed</Label>
          <Input
            id="loan-principal"
            inputMode="decimal"
            value={principal}
            onChange={(event) => setPrincipal(event.target.value)}
            placeholder="500000.00"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="loan-rate">Annual rate, as a decimal fraction</Label>
          <Input
            id="loan-rate"
            inputMode="decimal"
            value={interestRate}
            onChange={(event) => setInterestRate(event.target.value)}
            placeholder="0.12"
          />
          {/* F-02/F-03: the placeholder is an example value and the hint
              below it explains the unit, rather than the field holding an
              instruction where a value belongs. */}
          <p className="text-xs text-muted-foreground">0.12 is 12% a year. Up to six places.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="loan-start">Start date</Label>
          <Input
            id="loan-start"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="loan-term">Term, in months</Label>
          <Input
            id="loan-term"
            inputMode="numeric"
            value={termMonths}
            onChange={(event) => setTermMonths(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="loan-money-account">Money arrives in</Label>
          <Select
            id="loan-money-account"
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
          Record the drawdown
        </Button>
        {missing && (
          <p className="text-xs text-muted-foreground">
            Every field above is needed before this can be recorded.
          </p>
        )}
      </div>

      <div aria-live="polite">
        {create.isSuccess && (
          <p className="text-sm text-foreground">
            Recorded, with a {create.data.schedule.length}-period repayment schedule.{' '}
            <Link
              to={`/loans/${create.data.id}`}
              className="font-medium underline underline-offset-4"
            >
              Open the loan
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

export function LoansPage() {
  const { isAccounting } = useMode();
  const loans = useLoans();

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="Every loan here opens onto a repayment plan whose rows have to say whether each one has actually been recorded yet or is still only planned — which this version can only say in bookkeeping words." />
    );
  }

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Loans</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Money borrowed, and the plan for paying it back. Each loan carries its own schedule of
          instalments, and its interest is recognised period by period rather than all at the end.
        </p>
      </div>

      <QueryBoundary isLoading={loans.isLoading} isError={loans.isError} error={loans.error}>
        {loans.data && loans.data.length === 0 && (
          <EmptyState
            icon={Landmark}
            title="No loans yet"
            description="Record a drawdown and its full repayment schedule is generated at the same time."
          />
        )}

        {/* A-06, and `numeric` marked explicitly — see the note on the
            prepaid register for why the primitive does not infer it. */}
        {loans.data && loans.data.length > 0 && (
          <Table
            caption="Every loan on the books, with what was borrowed and the term agreed."
            stickyHeader
          >
            <TableHeader>
              <TableRow>
                <TableHead>Lender</TableHead>
                <TableHead numeric>Amount borrowed</TableHead>
                <TableHead numeric>Annual rate</TableHead>
                <TableHead>Started</TableHead>
                <TableHead numeric>Term (months)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loans.data.map((loan) => (
                <TableRow key={loan.id}>
                  <TableCell>
                    <Link to={`/loans/${loan.id}`} className="font-medium hover:underline">
                      {loan.lenderName}
                    </Link>
                  </TableCell>
                  <TableCell numeric>{formatMoney(loan.principal)}</TableCell>
                  {/* A rate is not money, so it is neither formatted as
                      money nor converted to a percentage here (A6). */}
                  <TableCell numeric className="text-muted-foreground">
                    {loan.interestRate}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDay(loan.startDate)}
                  </TableCell>
                  <TableCell numeric className="text-muted-foreground">
                    {loan.termMonths}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      <section className="space-y-3" aria-labelledby="loan-create-heading">
        <h2 id="loan-create-heading" className="text-lg font-semibold text-foreground">
          Record a loan drawdown
        </h2>
        <CreateLoanForm />
      </section>
    </div>
  );
}
