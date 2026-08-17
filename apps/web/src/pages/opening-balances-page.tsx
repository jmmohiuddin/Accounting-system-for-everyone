import { useState, type ReactNode } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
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
import { formatMoney } from '@/lib/format-money.js';
import { formatStatementDateLong } from '@/components/statements/statement-format.js';
import { useMode } from '@/mode';
import { useAccounts, useMoneyAccounts } from '@/query';
import {
  useOpeningBalanceSuspense,
  usePostOpeningBalances,
  usePreviewOpeningBalances,
} from '@/query/hooks/use-opening-balances.js';
import { ApiError } from '@/api';
import type {
  OpeningBalanceLineInput,
  OpeningBalanceResultDto,
} from '@/api/endpoints/opening-balances.js';

/**
 * Starting balances — FR-06, AC-189.
 *
 * A business migrating into this app does not start at zero. It starts with
 * whatever it already owns and owes, and without this screen its very first
 * Balance Sheet is simply wrong, with every ratio derived from it wrong
 * alongside. `OPENING_BALANCE` has been an entry type since Phase 1A and had
 * never once been written.
 *
 * ── Three things about this screen are deliberate ──────────────────────
 *
 * **1. Nothing is written until the reader has seen what will happen.** The
 * backend's `preview` is pure — it takes the figures, returns the totals and
 * the difference, and touches no database at all. This is the one place a
 * whole prior history enters the books, so the check step is not a
 * confirmation dialog bolted on the end; it is a separate step with the real
 * arithmetic in it, done by the server.
 *
 * **2. A difference is shown, never absorbed.** Where the figures do not
 * agree, the backend puts the difference into a clearly named holding
 * account and returns a whole sentence saying what the reader now has to do.
 * That sentence is the loudest thing on the finished screen. The two
 * alternatives were both worse: refusing the migration leaves a business
 * with badly kept prior records no way in at all, and quietly folding the
 * difference into the owner's share buries it somewhere nobody will ever
 * find it. A named holding balance is the honest middle, and it is only
 * honest if the interface keeps saying so — so the finished state is styled
 * as unfinished business, not as a success.
 *
 * **3. The date is the business's own, not today's.** The entry is dated to
 * the day the figures describe, and the screen restates that date before
 * saving and after. An opening balance stamped with today's date would put a
 * year of history into this month.
 *
 * ── Vocabulary (V-01) ──────────────────────────────────────────────────
 *
 * Reachable in Simple mode, so no Tier 1 term appears. The two sides of the
 * entry are the one genuinely hard call: the dictionary (§13.2) has no row
 * for debit and credit, because in Simple mode they are not supposed to
 * exist. §13.3's instruction is to write two whole labels rather than
 * substitute a word inside a sentence, so the sides are named for what the
 * figures on them actually are — "What you own" and "What you owe and
 * what's yours", which together are the accounting equation in the
 * dictionary's own words.
 *
 * The imprecision is recorded rather than hidden: an amount that *reduces*
 * something owned (money already written off equipment) belongs on the
 * second side and neither label describes it well. The backend accepts it
 * either way and AC-054 is explicit that an abnormal opening balance is a
 * signal rather than an error, so the form does not refuse it — but the
 * labels do not name that case, and closing that gap is a copy decision for
 * Document 8 rather than one to make silently in a component file (§21).
 */

type Step = 'date' | 'balances' | 'check' | 'done';

interface LineDraft {
  key: string;
  accountId: string;
  side: 'DEBIT' | 'CREDIT';
  amount: string;
  moneyAccountId: string;
}

let nextKey = 0;
function emptyLine(): LineDraft {
  nextKey += 1;
  return { key: `line-${nextKey}`, accountId: '', side: 'DEBIT', amount: '', moneyAccountId: '' };
}

/** The native-input constraint the Record flow's forms already use. */
const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

/**
 * What the reader typed, in the fixed-2dp form the API accepts (F-06).
 *
 * Text only — the separators a person actually types are stripped and the
 * decimals are padded out. Nothing is rounded and nothing is added up: a
 * figure with more decimal places than the wire format allows is sent
 * unchanged so the backend refuses it in its own words, rather than being
 * silently altered on its way out of the browser.
 */
export function toWireAmount(typed: string): string {
  const cleaned = typed.replace(/[৳,\s]/g, '');
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return cleaned;
  const [, whole = '0', decimals = ''] = match;
  return `${whole}.${decimals.padEnd(2, '0')}`;
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function OpeningBalancesPage() {
  const { mode } = useMode();
  const simple = mode === 'SIMPLE';

  const SIDE_LABEL: Record<LineDraft['side'], string> = simple
    ? { DEBIT: 'What you own', CREDIT: "What you owe and what's yours" }
    : { DEBIT: 'Debit', CREDIT: 'Credit' };

  const [step, setStep] = useState<Step>('date');
  const [asOfDate, setAsOfDate] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [result, setResult] = useState<OpeningBalanceResultDto | null>(null);

  const { data: accounts } = useAccounts();
  const { data: moneyAccounts } = useMoneyAccounts();
  const suspense = useOpeningBalanceSuspense();
  const previewMutation = usePreviewOpeningBalances();
  const postMutation = usePostOpeningBalances();

  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]));
  const activeAccounts = (accounts ?? []).filter((a) => a.archivedAt === null);
  const preview = previewMutation.data ?? null;

  // `suspense.side` is the side the balancing figure goes ON — i.e. the side
  // that is SHORT. The side carrying more is therefore the other one, and
  // that is the one worth naming to the reader.
  const heavierSide: LineDraft['side'] = preview?.suspense?.side === 'DEBIT' ? 'CREDIT' : 'DEBIT';

  /** §2.1: account codes are never visible in Simple mode. */
  const accountLabel = (id: string) => {
    const found = accountById.get(id);
    if (!found) return '';
    return simple ? found.name : `${found.code} ${found.name}`;
  };

  function toPayload(): OpeningBalanceLineInput[] {
    return lines
      .filter((line) => line.accountId && line.amount.trim() !== '')
      .map((line) => ({
        accountId: line.accountId,
        ...(line.side === 'DEBIT'
          ? { debit: toWireAmount(line.amount) }
          : { credit: toWireAmount(line.amount) }),
        ...(line.moneyAccountId ? { moneyAccountId: line.moneyAccountId } : {}),
      }));
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function handleCheck() {
    previewMutation.mutate(toPayload(), { onSuccess: () => setStep('check') });
  }

  function handleSave() {
    postMutation.mutate(
      { asOfDate, lines: toPayload() },
      {
        onSuccess: (saved) => {
          setResult(saved);
          setStep('done');
        },
      },
    );
  }

  return (
    <div className="mx-auto max-w-[720px] space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Starting balances</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          What your business already owned and owed on the day you moved into this app. Enter these
          once and every figure this app shows you afterwards starts from the truth.
        </p>
      </div>

      {/* The single visible trace of a migration that did not add up. It
          stays here until someone resolves it, on every visit. */}
      {suspense.data && !suspense.data.resolved && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Still to sort out</AlertTitle>
          <AlertDescription>
            {formatMoney(suspense.data.balance)} of your starting figures has never been explained.
            It is being held aside, and your books balance in the meantime, but it needs a home
            before you rely on what you own &amp; owe.
          </AlertDescription>
        </Alert>
      )}

      {step === 'date' && (
        <section className="space-y-4 rounded-lg border border-border bg-card p-4">
          <h2 className="text-lg font-semibold text-foreground">When do these figures apply?</h2>
          <p className="text-sm text-muted-foreground">
            Give the last day covered by your old records. Your starting figures are what you had at
            the end of that day, and everything you record in this app starts from the day after.
          </p>
          <Field
            id="opening-as-of"
            label="Last day of your old records"
            hint="These figures are dated to this day, not to today."
          >
            <Input
              id="opening-as-of"
              type="date"
              aria-describedby="opening-as-of-hint"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              required
            />
          </Field>
          <Button type="button" onClick={() => setStep('balances')} disabled={!asOfDate}>
            Next
          </Button>
          {!asOfDate && (
            <p className="text-xs text-muted-foreground">
              Pick a date to carry on. Nothing is saved until you have seen what it will do.
            </p>
          )}
        </section>
      )}

      {step === 'balances' && (
        <section className="space-y-4">
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-lg font-semibold text-foreground">
              What you had on {formatStatementDateLong(asOfDate)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              One row for each figure — the cash in the till, the stock on the shelf, what customers
              still owed you, what you still owed suppliers, and your own money in the business.
            </p>
          </div>

          {lines.map((line, index) => (
            <fieldset
              key={line.key}
              className="space-y-3 rounded-lg border border-border bg-card p-4"
            >
              <legend className="px-1 text-xs font-medium text-muted-foreground">
                Figure {index + 1}
              </legend>

              <Field id={`${line.key}-account`} label={simple ? 'Category' : 'Account'}>
                <Select
                  id={`${line.key}-account`}
                  value={line.accountId}
                  onChange={(e) => updateLine(line.key, { accountId: e.target.value })}
                >
                  <option value="">Choose one…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {simple ? a.name : `${a.code} ${a.name}`}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                id={`${line.key}-side`}
                label="Which side is this?"
                hint="Cash, stock and what customers owe you go on the first. What you owe, and your own money in the business, go on the second."
              >
                <Select
                  id={`${line.key}-side`}
                  aria-describedby={`${line.key}-side-hint`}
                  value={line.side}
                  onChange={(e) =>
                    updateLine(line.key, { side: e.target.value as LineDraft['side'] })
                  }
                >
                  <option value="DEBIT">{SIDE_LABEL.DEBIT}</option>
                  <option value="CREDIT">{SIDE_LABEL.CREDIT}</option>
                </Select>
              </Field>

              <Field id={`${line.key}-amount`} label="Amount">
                <Input
                  id={`${line.key}-amount`}
                  inputMode="decimal"
                  pattern={AMOUNT_PATTERN}
                  placeholder="52,000"
                  value={line.amount}
                  onChange={(e) => updateLine(line.key, { amount: e.target.value })}
                />
              </Field>

              {/* The money location's own live balance starts wrong without
                  this. The app cannot tell which categories are money
                  locations from what the API returns, so the picker is
                  offered on every row and explained rather than guessed at. */}
              <Field
                id={`${line.key}-money-account`}
                label="Money location (optional)"
                hint="Only if this figure is the balance of a particular bank account, wallet or cash box — pick which one, so its own running balance starts correct too."
              >
                <Select
                  id={`${line.key}-money-account`}
                  aria-describedby={`${line.key}-money-account-hint`}
                  value={line.moneyAccountId}
                  onChange={(e) => updateLine(line.key, { moneyAccountId: e.target.value })}
                >
                  <option value="">Not a specific money location</option>
                  {(moneyAccounts ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>

              {lines.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove figure ${index + 1}`}
                  onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Remove
                </Button>
              )}
            </fieldset>
          ))}

          <Button
            type="button"
            variant="outline"
            onClick={() => setLines((current) => [...current, emptyLine()])}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add another figure
          </Button>

          {previewMutation.isError && (
            <Alert variant="destructive">
              <AlertTitle>Have another look at these figures</AlertTitle>
              <AlertDescription>
                {errorMessage(
                  previewMutation.error,
                  'These figures could not be checked. Nothing was saved and what you typed is still here.',
                )}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setStep('date')}>
              Back
            </Button>
            <Button
              type="button"
              onClick={handleCheck}
              loading={previewMutation.isPending}
              loadingLabel="Checking…"
            >
              Check these figures
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Checking changes nothing. It shows you exactly what saving these would do first.
          </p>
        </section>
      )}

      {step === 'check' && preview && (
        <section className="space-y-4" aria-live="polite">
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-lg font-semibold text-foreground">Before anything is saved</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Nothing has been written yet. These figures will be dated{' '}
              <strong>{formatStatementDateLong(asOfDate)}</strong>, not today.
            </p>
          </div>

          <Table caption="The two sides of your starting figures, added up by the app, and the difference between them.">
            <TableHeader>
              <TableRow>
                <TableHead>Side</TableHead>
                {/* N-01/N-02 via the primitive rather than by hand — these
                    are money columns, so header and figures right-align
                    together. */}
                <TableHead numeric>Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>{SIDE_LABEL.DEBIT}</TableCell>
                <TableCell numeric>{formatMoney(preview.totalDebit)}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>{SIDE_LABEL.CREDIT}</TableCell>
                <TableCell numeric>{formatMoney(preview.totalCredit)}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-semibold">Difference</TableCell>
                <TableCell numeric className="font-semibold">
                  {formatMoney(preview.difference)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>

          {preview.balances ? (
            <Alert>
              <AlertTitle>These two sides agree</AlertTitle>
              <AlertDescription>
                Your old records add up. Saving these puts them into this app exactly as they stand.
              </AlertDescription>
            </Alert>
          ) : (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>These two sides do not agree yet</AlertTitle>
              <AlertDescription>
                <p>
                  There is {formatMoney(preview.suspense?.amount ?? '0.00')} more on the{' '}
                  {SIDE_LABEL[heavierSide]} side than on the other. You can still carry on: that
                  amount is parked in a clearly named place of its own, so your books balance from
                  day one and the unexplained figure stays visible until you find what it belongs
                  to.
                </p>
                <p className="mt-2">
                  It will not be quietly folded into your own share, where nobody would ever find it
                  again.
                </p>
              </AlertDescription>
            </Alert>
          )}

          <Table
            caption="Each figure as it will be saved."
            // R-01: on a phone the category stays put while the amounts
            // scroll sideways.
            frozenFirstColumn
          >
            <TableHeader>
              <TableRow>
                <TableHead>{simple ? 'Category' : 'Account'}</TableHead>
                <TableHead>Side</TableHead>
                <TableHead numeric>Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines
                .filter((line) => line.accountId && line.amount.trim() !== '')
                .map((line) => (
                  <TableRow key={line.key}>
                    <TableCell>{accountLabel(line.accountId)}</TableCell>
                    <TableCell>{SIDE_LABEL[line.side]}</TableCell>
                    <TableCell numeric>{formatMoney(toWireAmount(line.amount))}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>

          {postMutation.isError && (
            <Alert variant="destructive">
              <AlertTitle>Nothing was saved</AlertTitle>
              <AlertDescription>
                {errorMessage(
                  postMutation.error,
                  'These figures could not be saved. Nothing was written and what you typed is still here.',
                )}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setStep('balances')}>
              Back
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              loading={postMutation.isPending}
              loadingLabel="Saving…"
            >
              Save these starting balances
            </Button>
          </div>
        </section>
      )}

      {step === 'done' && result && (
        <section className="space-y-4" aria-live="polite">
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-lg font-semibold text-foreground">
              {result.unresolvedTask
                ? 'Saved — with something still to sort out'
                : 'Your starting balances are saved'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Dated {formatStatementDateLong(asOfDate)}, filed as {result.referenceNumber}.
            </p>
          </div>

          {/* The service's own sentence, rendered whole. It names the amount,
              says where it is sitting, and says what has to happen before the
              reader relies on a statement. Paraphrasing it here would be a
              second, unreviewed version of the only instruction the reader
              gets. */}
          {result.unresolvedTask && (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>What is still open</AlertTitle>
              <AlertDescription>{result.unresolvedTask}</AlertDescription>
            </Alert>
          )}

          <p className="text-sm text-muted-foreground">
            <Link
              to="/verification"
              className="underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Check that everything adds up
            </Link>{' '}
            or{' '}
            <Link
              to="/reports/balance-sheet"
              className="underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              see what you own &amp; owe
            </Link>
            .
          </p>
        </section>
      )}
    </div>
  );
}
