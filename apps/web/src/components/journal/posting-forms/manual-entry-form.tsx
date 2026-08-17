import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { JournalEntryDto } from '@nfos/shared';
import { usePostManualEntry } from '@/query';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Textarea } from '@/components/ui/textarea.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { AccountSelect } from '../account-select.js';
import { FounderSelect } from '../founder-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { manualEntryTotals } from '../manual-entry-total.js';

/**
 * FR-40 — the manual, multi-line entry.
 *
 * Every other form in the Record flow collects the fields of ONE fixed
 * shape: an expense is a category, a money location and an amount. This one
 * collects lines, and the accountant decides what they are. It is the only
 * screen in the product from which a compound entry, a reclassification, or
 * anything else the eight fixed actions do not anticipate can be recorded.
 *
 * ── Accounting mode only ────────────────────────────────────────────────
 *
 * "Debit" and "credit" are Tier 1 terms (§13.3) and there is no honest
 * two-word paraphrase of them — "in/out" and "up/down" are each wrong for
 * half the chart of accounts, because a debit raises an expense and lowers
 * a liability. `JournalLinesTable` reached the same conclusion for reading
 * an entry and renders a different table rather than translated column
 * headers. Writing one cannot be handled that way: there is no Simple-mode
 * version of "put this amount on the debit side" that is both plain and
 * true. So this action is not offered in Simple mode at all
 * (`record-actions.ts`), which is V-01b's own instruction — absent from the
 * DOM rather than reworded into something that is not correct.
 *
 * ── F-11: this form validates nothing about the accounting ──────────────
 *
 * The running total and the disabled Submit are an affordance, not a rule:
 * see `manual-entry-total.ts` for why a client-side sum is permitted here
 * and what it is explicitly not. Whether an entry may be recorded is
 * decided entirely by the backend — balance (BR-01), the minimum-line rule
 * (V-01), the money floor (BR-19), the equity allow-list (BR-24), owner and
 * money-location attribution, and the fiscal period lock. When it refuses,
 * its own sentence is what the founder reads, rendered verbatim by
 * `PostingFormShell`. Nothing here paraphrases, summarises or second-guesses
 * that answer.
 *
 * The two things this form DOES do to a field are keyboard affordances,
 * not judgements: typing in one amount column clears the other (a line has
 * one side; the alternative is submitting something the ledger will refuse
 * for a reason the reader could have been spared), and a line cannot be
 * removed below two, which is what an entry is.
 */

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

interface DraftLine {
  /** Stable across re-orders and removals, so React keeps each row's own
   * input state with the row rather than with its index. */
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  moneyAccountId: string;
  founderId: string;
}

let nextLineKey = 0;
function emptyLine(): DraftLine {
  nextLineKey += 1;
  return {
    key: `line-${nextLineKey}`,
    accountId: '',
    debit: '',
    credit: '',
    moneyAccountId: '',
    founderId: '',
  };
}

export function ManualEntryForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [lines, setLines] = useState<DraftLine[]>(() => [emptyLine(), emptyLine()]);
  const [reason, setReason] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const mutation = usePostManualEntry();

  const totals = manualEntryTotals(lines);

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        entryDate: entryDate || undefined,
        reason,
        lines: lines.map((line) => ({
          accountId: line.accountId,
          // Omitted rather than sent as "", so the request says "this line
          // has no credit" instead of "this line has a credit of nothing".
          ...(line.debit.trim() ? { debit: line.debit.trim() } : {}),
          ...(line.credit.trim() ? { credit: line.credit.trim() } : {}),
          ...(line.moneyAccountId ? { moneyAccountId: line.moneyAccountId } : {}),
          ...(line.founderId ? { founderId: line.founderId } : {}),
        })),
      },
      // Wrapped rather than passed straight through: TanStack calls
      // `onSuccess(data, variables, context)`, and `onPosted` takes the
      // entry alone.
      { onSuccess: (entry) => onPosted(entry) },
    );
  }

  return (
    <PostingFormShell
      title="Manual Entry"
      description="Write the lines yourself — any accounts, any number of them. For a compound or unusual entry the other actions cannot express."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
      submitLabel="Post entry"
      // The reason is on screen directly under the totals (`describeBalance`)
      // — a disabled button that does not say why is a dead end (F-05).
      submitDisabled={!totals.balanced}
    >
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Money Location</TableHead>
              <TableHead>Founder</TableHead>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
              <TableHead>
                <span className="sr-only">Remove line</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => {
              const position = index + 1;
              const ids = {
                account: `manual-line-${line.key}-account`,
                money: `manual-line-${line.key}-money`,
                founder: `manual-line-${line.key}-founder`,
                debit: `manual-line-${line.key}-debit`,
                credit: `manual-line-${line.key}-credit`,
              };
              return (
                <TableRow key={line.key}>
                  <TableCell>
                    {/* A column header names a column; a screen reader
                        landing on the control itself hears nothing from it.
                        A-11: every control carries its own label, and the
                        line number is in it so "which row am I on" is
                        answerable without sight. */}
                    <Label htmlFor={ids.account} className="sr-only">
                      {`Account, line ${position}`}
                    </Label>
                    <AccountSelect
                      id={ids.account}
                      valueField="id"
                      value={line.accountId}
                      onChange={(value) => updateLine(line.key, { accountId: value })}
                      placeholder="Select an account…"
                      required
                    />
                  </TableCell>
                  <TableCell>
                    <Label htmlFor={ids.money} className="sr-only">
                      {`Money Location, line ${position}`}
                    </Label>
                    <MoneyAccountSelect
                      id={ids.money}
                      value={line.moneyAccountId}
                      onChange={(value) => updateLine(line.key, { moneyAccountId: value })}
                      placeholder="None"
                      allowEmpty
                    />
                  </TableCell>
                  <TableCell>
                    <Label htmlFor={ids.founder} className="sr-only">
                      {`Founder, line ${position}`}
                    </Label>
                    <FounderSelect
                      id={ids.founder}
                      value={line.founderId}
                      onChange={(value) => updateLine(line.key, { founderId: value })}
                      placeholder="None"
                      allowEmpty
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Label htmlFor={ids.debit} className="sr-only">
                      {`Debit, line ${position}`}
                    </Label>
                    <Input
                      id={ids.debit}
                      inputMode="decimal"
                      pattern={AMOUNT_PATTERN}
                      placeholder="0.00"
                      className="text-right tabular-nums"
                      value={line.debit}
                      onChange={(e) => updateLine(line.key, { debit: e.target.value, credit: '' })}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Label htmlFor={ids.credit} className="sr-only">
                      {`Credit, line ${position}`}
                    </Label>
                    <Input
                      id={ids.credit}
                      inputMode="decimal"
                      pattern={AMOUNT_PATTERN}
                      placeholder="0.00"
                      className="text-right tabular-nums"
                      value={line.credit}
                      onChange={(e) => updateLine(line.key, { credit: e.target.value, debit: '' })}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      // An entry is at least two lines (V-01). Removing the
                      // last of them would leave a form that cannot be
                      // submitted and no way back except reloading.
                      disabled={lines.length <= 2}
                      onClick={() =>
                        setLines((current) => current.filter((row) => row.key !== line.key))
                      }
                      aria-label={`Remove line ${position}`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => setLines((current) => [...current, emptyLine()])}
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add a line
        </Button>

        {/* The running total. `role="status"` so the balance is announced as
            it changes rather than only being visible — this is the one piece
            of feedback the whole screen turns on. */}
        <div className="text-right text-sm" role="status">
          <div className="tabular-nums">
            <span className="text-muted-foreground">Total debits </span>
            {formatMoney(totals.debit)}
            <span className="text-muted-foreground"> · Total credits </span>
            {formatMoney(totals.credit)}
          </div>
          {/* A-03: the state is a WORD, never a colour on its own. */}
          <div className={totals.balanced ? 'text-foreground' : 'text-muted-foreground'}>
            {describeBalance(totals)}
          </div>
        </div>
      </div>

      <FormField
        id="manual-entry-reason"
        label="What this entry is for"
        hint="Required. This is the only record of why the entry was made."
      >
        <Textarea
          id="manual-entry-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
        />
      </FormField>

      <FormField id="manual-entry-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="manual-entry-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

/**
 * The one sentence under the totals. Every state says something specific —
 * F-05: a disabled Submit that does not say why is a dead end, and "Out of
 * balance" without the figure makes the reader do the subtraction the screen
 * already did.
 */
function describeBalance(totals: ReturnType<typeof manualEntryTotals>): string {
  if (totals.hasUnreadableAmount) {
    return 'One of the amounts is not a number yet, so the two sides cannot be compared.';
  }
  if (totals.heavierSide === null) {
    return totals.balanced
      ? 'Balanced — this can be recorded.'
      : 'Nothing entered yet. Both sides have to come to the same total before this can be recorded.';
  }
  const side = totals.heavierSide === 'debit' ? 'debits' : 'credits';
  return `Out of balance by ${formatMoney(totals.difference)} — ${side} are higher. Both sides have to match before this can be recorded.`;
}
