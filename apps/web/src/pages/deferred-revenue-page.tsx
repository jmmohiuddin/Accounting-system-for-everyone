import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { HandCoins } from 'lucide-react';
import { ApiError } from '@/api';
import { useMode } from '@/mode';
import { useAccounts } from '@/query/hooks/use-accounts.js';
import { useClients } from '@/query/hooks/use-client-due.js';
import { useMoneyAccounts } from '@/query/hooks/use-money-accounts.js';
import {
  useAdjustmentSchedule,
  useCreateDeferredRevenueItem,
  useDeferredRevenueItems,
} from '@/query/hooks/use-adjustments.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { EmptyState } from '@/components/empty-state.js';
import { ScheduleTable } from '@/components/ui/schedule-table.js';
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
import { formatDayRange } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';
import { AccountingOnlyPanel } from './adjustments-page.js';
import { SCHEDULE_COLUMNS, toScheduleRows } from './prepaid-register-page.js';

/**
 * Deferred revenue register — PRD screen 46, F-44 / AC-091 / AC-092.
 *
 * Money received before the work is delivered is a LIABILITY, recognised
 * as revenue one period at a time as the work is actually done. Recording
 * one here banks the money AND writes the whole recognition plan
 * atomically.
 *
 * The mirror image of the prepaid register, and it reuses that screen's
 * row mapping and columns rather than restating them — the two schedules
 * are the same table of the same engine's rows, and a second copy is how
 * they would eventually start rendering a cancelled period differently.
 *
 * Everything in the prepaid register's header comment about A6 (the
 * per-period amount is the engine's, never divided here), about the
 * missing totals row, and about why the screen refuses in Simple mode
 * applies here unchanged.
 */

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Nothing was recorded.';
}

function CreateDeferredRevenueForm() {
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [coverageStart, setCoverageStart] = useState('');
  const [coverageEnd, setCoverageEnd] = useState('');
  const [periodCount, setPeriodCount] = useState('12');
  const [revenueAccountId, setRevenueAccountId] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [clientId, setClientId] = useState('');

  const revenueAccounts = useAccounts('REVENUE');
  const moneyAccounts = useMoneyAccounts();
  const clients = useClients(false);
  const create = useCreateDeferredRevenueItem();

  const periods = Number(periodCount);
  const missing =
    !description.trim() ||
    !totalAmount.trim() ||
    !coverageStart ||
    !coverageEnd ||
    !Number.isInteger(periods) ||
    periods < 1 ||
    !revenueAccountId ||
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
        revenueAccountId,
        moneyAccountId,
        ...(clientId ? { clientId } : {}),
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
          <Label htmlFor="deferred-description">What the money is for</Label>
          <Input
            id="deferred-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="A year of retainer, paid up front"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="deferred-amount">Amount received</Label>
          <Input
            id="deferred-amount"
            inputMode="decimal"
            value={totalAmount}
            onChange={(event) => setTotalAmount(event.target.value)}
            placeholder="240000.00"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="deferred-periods">Number of periods</Label>
          <Input
            id="deferred-periods"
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
          <Label htmlFor="deferred-coverage-start">Delivery starts</Label>
          <Input
            id="deferred-coverage-start"
            type="date"
            value={coverageStart}
            onChange={(event) => setCoverageStart(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="deferred-coverage-end">Delivery ends</Label>
          <Input
            id="deferred-coverage-end"
            type="date"
            value={coverageEnd}
            onChange={(event) => setCoverageEnd(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="deferred-revenue-account">Revenue category it becomes</Label>
          <Select
            id="deferred-revenue-account"
            value={revenueAccountId}
            onChange={(event) => setRevenueAccountId(event.target.value)}
          >
            <option value="">Choose one</option>
            {(revenueAccounts.data ?? []).map((account) => (
              <option key={account.id} value={account.id}>
                {account.code} {account.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="deferred-money-account">Received into</Label>
          <Select
            id="deferred-money-account"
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
          {/* F-05: optional, and it says so, because the balance of the
              form otherwise reads as "everything here is required". */}
          <Label htmlFor="deferred-client">Client (optional)</Label>
          <Select
            id="deferred-client"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
          >
            <option value="">Not tied to one client</option>
            {(clients.data ?? []).map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={missing || create.isPending}>
          Record it
        </Button>
        {missing && (
          <p className="text-xs text-muted-foreground">
            Everything except the client is needed before this can be recorded.
          </p>
        )}
      </div>

      <div aria-live="polite">
        {create.isSuccess && (
          <p className="text-sm text-foreground">
            Recorded, with a {create.data.schedule.length}-period recognition plan, as entry{' '}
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

function DeferredRevenueSchedule({ itemId, caption }: { itemId: string; caption: string }) {
  const schedule = useAdjustmentSchedule('DEFERRED_REVENUE', itemId);

  return (
    <ScheduleTable
      caption={caption}
      summary="Each period recognises part of what was received in advance as revenue actually earned. Only a posted period has an entry to open."
      periodLabel="Period"
      columns={SCHEDULE_COLUMNS}
      rows={toScheduleRows(schedule.data ?? [])}
      loading={schedule.isLoading}
      error={schedule.isError ? describeError(schedule.error) : undefined}
    />
  );
}

export function DeferredRevenuePage() {
  const { isAccounting } = useMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const clientFilter = searchParams.get('clientId') ?? '';
  const items = useDeferredRevenueItems(clientFilter ? { clientId: clientFilter } : {});
  const clients = useClients(false);
  const clientNameById = new Map((clients.data ?? []).map((client) => [client.id, client.name]));

  const selectedId = searchParams.get('itemId');
  const selected = items.data?.find((item) => item.id === selectedId) ?? null;

  function setParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams);
    if (value) params.set(key, value);
    else params.delete(key);
    setSearchParams(params, { replace: true });
  }

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="It shows a recognition plan period by period, and each row has to say whether it has actually been recorded yet or is still only planned — which this version can only say in bookkeeping words." />
    );
  }

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Deferred Revenue</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Money received before the work is delivered. Until the work is done it is owed back rather
          than earned, so it is recognised as revenue one period at a time as delivery happens.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:max-w-xs">
        <div className="space-y-1.5">
          <Label htmlFor="deferred-client-filter">Client</Label>
          <Select
            id="deferred-client-filter"
            value={clientFilter}
            onChange={(event) => setParam('clientId', event.target.value)}
          >
            <option value="">All clients</option>
            {(clients.data ?? []).map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <QueryBoundary isLoading={items.isLoading} isError={items.isError} error={items.error}>
        {items.data && items.data.length === 0 && (
          <EmptyState
            icon={HandCoins}
            title={clientFilter ? 'Nothing for this client' : 'Nothing received in advance yet'}
            description="Record a retainer or a year of service paid up front, and its recognition plan is written at the same time."
          />
        )}

        {/* A-06, and `numeric` marked explicitly — see the note on the
            prepaid register for why the primitive does not infer it. */}
        {items.data && items.data.length > 0 && (
          <Table
            caption="Everything received before the work was delivered, with the period it covers."
            stickyHeader
          >
            <TableHeader>
              <TableRow>
                <TableHead>What the money is for</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Delivery</TableHead>
                <TableHead numeric>Periods</TableHead>
                <TableHead numeric>Amount received</TableHead>
                <TableHead numeric>Schedule</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.data.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.description}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {item.clientId ? (clientNameById.get(item.clientId) ?? '—') : '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDayRange(item.coverageStart, item.coverageEnd)}
                  </TableCell>
                  <TableCell numeric className="text-muted-foreground">
                    {item.periodCount}
                  </TableCell>
                  <TableCell numeric>{formatMoney(item.totalAmount)}</TableCell>
                  <TableCell numeric>
                    <Button variant="outline" size="sm" onClick={() => setParam('itemId', item.id)}>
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
        <section className="space-y-3" aria-labelledby="deferred-schedule-heading">
          <div>
            <h2 id="deferred-schedule-heading" className="text-lg font-semibold text-foreground">
              {selected.description}
            </h2>
            <p className="text-sm text-muted-foreground">
              {formatMoney(selected.totalAmount)} over {selected.periodCount} periods,{' '}
              {formatDayRange(selected.coverageStart, selected.coverageEnd)}.
            </p>
          </div>
          <DeferredRevenueSchedule
            key={selected.id}
            itemId={selected.id}
            caption={`Recognition plan for ${selected.description}.`}
          />
        </section>
      )}

      <section className="space-y-3" aria-labelledby="deferred-create-heading">
        <h2 id="deferred-create-heading" className="text-lg font-semibold text-foreground">
          Record money received in advance
        </h2>
        <CreateDeferredRevenueForm />
      </section>
    </div>
  );
}
