import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Landmark } from 'lucide-react';
import type { StatementColumnMappingDto } from '@nfos/shared';
import { useImportStatement, useReconciliationsForMoneyAccount } from '@/query';
import { ApiError } from '@/api';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Badge } from '@/components/ui/badge.js';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { EmptyState } from '@/components/empty-state.js';
import { formatMoney } from '@/lib/format-money.js';
import { useTerm } from '@/mode';

/**
 * Bank Reconciliation Engine landing page (Architecture §12): pick a
 * Money Location, see its past reconciliations, start a new one by
 * importing a statement. The matching workspace itself is a separate
 * page (`/reconciliation/:id`) — this page is purely "which account, and
 * what statement."
 */
export function ReconciliationPage() {
  const { t, mode } = useTerm();
  const [moneyAccountId, setMoneyAccountId] = useState('');

  return (
    <div className="space-y-6 p-6">
      <div>
        {/* §13.2: "Bank matching" / "Reconciliation" — same page, same
            route (M-05), same statement import. */}
        <h1 className="text-2xl font-semibold text-foreground">{t('reconciliation')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === 'SIMPLE'
            ? "Import a bank statement, match it against what you recorded, and settle anything that doesn't line up."
            : "Import a statement, match it against the ledger, resolve anything that doesn't match automatically."}
        </p>
      </div>

      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="reconcile-money-account">Money Location</Label>
        <MoneyAccountSelect
          id="reconcile-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
        />
      </div>

      {moneyAccountId && (
        <div className="grid gap-6 lg:grid-cols-2">
          <ImportStatementCard moneyAccountId={moneyAccountId} />
          <PastReconciliations moneyAccountId={moneyAccountId} />
        </div>
      )}
    </div>
  );
}

function PastReconciliations({ moneyAccountId }: { moneyAccountId: string }) {
  const { data, isLoading } = useReconciliationsForMoneyAccount(moneyAccountId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Past reconciliations</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {!isLoading && (data?.length ?? 0) === 0 && (
          <EmptyState
            icon={Landmark}
            title="No statements imported yet"
            description="Import a statement to start the first reconciliation for this account."
          />
        )}
        {!isLoading && data && data.length > 0 && (
          <ul className="divide-y divide-border">
            {data.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <Link
                    to={`/reconciliation/${item.id}`}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    {item.periodStart.slice(0, 10)} – {item.periodEnd.slice(0, 10)}
                  </Link>
                  <p className="text-xs text-muted-foreground">{item.fileName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-sm text-muted-foreground">
                    {formatMoney(item.closingBalance)}
                  </span>
                  <Badge variant={item.status === 'COMPLETED' ? 'success' : 'warning'}>
                    {item.status === 'COMPLETED' ? 'Reconciled' : 'In progress'}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ImportStatementCard({ moneyAccountId }: { moneyAccountId: string }) {
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [closingBalance, setClosingBalance] = useState('');
  const [dateColumn, setDateColumn] = useState('Date');
  const [amountColumn, setAmountColumn] = useState('Amount');
  const [descriptionColumn, setDescriptionColumn] = useState('Description');
  const [referenceColumn, setReferenceColumn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const mutation = useImportStatement();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    const columnMapping: StatementColumnMappingDto = {
      dateColumn,
      amountColumn,
      descriptionColumn,
      referenceColumn: referenceColumn || undefined,
    };
    mutation.mutate({
      moneyAccountId,
      periodStart,
      periodEnd,
      openingBalance,
      closingBalance,
      columnMapping,
      file,
    });
  }

  if (mutation.isSuccess) {
    return (
      <Card>
        <CardContent className="space-y-3 pt-6">
          <Alert>
            <AlertDescription>
              Imported {mutation.data.lineCount} line(s) — {mutation.data.matched} matched
              automatically,{' '}
              {mutation.data.unknown + mutation.data.ambiguous + mutation.data.duplicateCandidate}{' '}
              need your review.
            </AlertDescription>
          </Alert>
          <Button asChild>
            <Link to={`/reconciliation/${mutation.data.statementImport.id}`}>
              Go to matching workspace
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import a statement (CSV)</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={handleSubmit}>
          {mutation.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                {mutation.error instanceof ApiError
                  ? mutation.error.message
                  : 'Could not import this statement.'}
              </AlertDescription>
            </Alert>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="period-start">Period start</Label>
              <Input
                id="period-start"
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="period-end">Period end</Label>
              <Input
                id="period-end"
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opening-balance">Statement opening balance</Label>
              <Input
                id="opening-balance"
                inputMode="decimal"
                placeholder="0.00"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="closing-balance">Statement closing balance</Label>
              <Input
                id="closing-balance"
                inputMode="decimal"
                placeholder="0.00"
                value={closingBalance}
                onChange={(e) => setClosingBalance(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="statement-file">Statement file (CSV)</Label>
            <Input
              id="statement-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              required
            />
          </div>

          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">
              CSV column names (exactly as they appear in the file header)
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="col-date">Date column</Label>
                <Input
                  id="col-date"
                  value={dateColumn}
                  onChange={(e) => setDateColumn(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="col-amount">Amount column</Label>
                <Input
                  id="col-amount"
                  value={amountColumn}
                  onChange={(e) => setAmountColumn(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="col-description">Description column</Label>
                <Input
                  id="col-description"
                  value={descriptionColumn}
                  onChange={(e) => setDescriptionColumn(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="col-reference">Reference column (optional)</Label>
                <Input
                  id="col-reference"
                  value={referenceColumn}
                  onChange={(e) => setReferenceColumn(e.target.value)}
                />
              </div>
            </div>
          </fieldset>

          <Button type="submit" disabled={mutation.isPending || !file}>
            {mutation.isPending ? 'Importing…' : 'Import and run automatic matching'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
