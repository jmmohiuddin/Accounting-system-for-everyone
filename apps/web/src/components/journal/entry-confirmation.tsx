import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronDown, Info, Undo2 } from 'lucide-react';
import type { EntryBalanceExplanationDto, EntryExplanationDto } from '@nfos/shared';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardHeader } from '@/components/ui/card.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { ExplainedSentence } from '@/components/explained-sentence.js';
import { useIsSimpleMode } from '@/components/learning';
import { useEntryExplanation, useReverseJournalEntry } from '@/query';
import { formatMoney } from '@/lib/format-money.js';
import { cn } from '@/lib/utils';

/**
 * **Consequence Panel** — Document 8 §6.3 and §11.1, the product's signature
 * interaction and the confirmation half of Simple Mode (FR-32, FR-33,
 * FR-182). Until this existed, posting an entry navigated straight to the
 * accountant-facing view of it, so someone who clicked "Record an Expense"
 * landed on a table of debits and credits. The PRD calls that the single
 * largest gap in the product (audit AUD-32).
 *
 * §11.1 specifies five parts and four hard rules, and each is implemented
 * here as follows:
 *
 * 1. **A quiet confirmation, in the user's own framing** — the backend's
 *    headline, with its figure typeset in.
 * 2. **What changed** — one row per balance the entry moved, each stating
 *    how it moved and where it now stands.
 * 3. **What did not change, where its absence would confuse** — see
 *    `unchangedFacts` below, which is deliberately conservative.
 * 4. **Why, where the outcome could surprise** — the backend's `notes`.
 * 5. **Actions** — record another · show me the accounting · undo.
 *
 * | Rule | How |
 * | --- | --- |
 * | CP-01 | Every word and figure is read from the **stored** entry via `useEntryExplanation(entryId)`, never from the form that created it (PRD §23.1, TR-TXN-03). Nothing here decides what happened; it decides where on the card each sentence sits. That division is why the screen cannot drift out of agreement with the books. |
 * | CP-02 | A panel, never a toast. `JournalNewEntryPage` deliberately fires no success toast alongside it. |
 * | CP-03 | "Show me the accounting" is one clearly-named click and is never navigated to automatically. |
 * | CP-04 | Undo posts a **correction** — a reversing entry — and says so. Nothing is ever deleted, and the panel then explains the correction, because a correction is itself something that happened to the books. |
 *
 * A-07: posting outcomes are announced. The `role="status"` region below is
 * rendered in every branch at the same position so it survives the
 * pending → loaded transition; a live region created at the same moment as
 * its content is announced unreliably or not at all.
 *
 * GAC-06 governs the fixed copy too — the labels say "Where the money is",
 * "What it was for", "What changed" and "Explain this", never a column
 * header. Mode is read through the learning layer's seam (`useIsSimpleMode`,
 * bridged onto `src/mode/` in `main.tsx`) rather than `useMode()`, which
 * throws outside a `ModeProvider` — this panel is mounted by four screens
 * whose tests stand up no mode system, and Simple is both the safe default
 * and the product's own.
 */

export interface EntryConfirmationProps {
  entryId: string;
  /** Rendered as the primary action. Omit and no primary button shows —
   * a dialog that closes itself supplies its own. */
  onDone?: () => void;
  doneLabel?: string;
  /**
   * FR-35 — the second of §11.1's actions, offered only where there is
   * somewhere to go back to. `onDone` repeats the action just performed;
   * this one abandons it and returns to the picker. Omit and it is absent:
   * a dialog has no picker behind it.
   */
  onRecordSomethingElse?: () => void;
  className?: string;
}

/**
 * How the posted entry moved one balance, taken from the entry's own lines.
 *
 * §11.1 asks for before → after pairs. The API sends the **after** figure
 * (read from the Balance Engine) and every posted line, but no before
 * figure — and this component will not subtract one from the other to invent
 * it. `EntryBalanceExplanationDto` is explicit that a balance is "always read
 * from the Balance Engine, never arithmetic done on the entry itself", and a
 * client that quietly starts doing decimal arithmetic on money is exactly how
 * a confirmation begins to disagree with the books.
 *
 * Movement + resulting balance carries the same information as before +
 * after, with no figure on screen that the ledger did not produce. A true
 * `previousBalance` on the DTO would let this render the literal pair; until
 * the API ships one, this is the honest form of it.
 *
 * Matched by identity, never by summing: if two lines touched the same
 * balance, the movement is omitted rather than added up.
 */
function movementFor(
  balance: EntryBalanceExplanationDto,
  lines: EntryExplanationDto['lines'],
): { direction: 'UP' | 'DOWN'; amount: string } | null {
  const matching = lines.filter((line) =>
    balance.scope === 'MONEY_LOCATION'
      ? balance.moneyAccountId !== null && line.moneyAccountId === balance.moneyAccountId
      : balance.accountId !== null && line.accountId === balance.accountId,
  );
  const only = matching.length === 1 ? matching[0] : undefined;
  return only ? { direction: only.direction, amount: only.amount } : null;
}

/**
 * §11.1 part 3 — "what did not change, where its absence would confuse".
 *
 * Only facts that are **structurally** true of the posted entry qualify. An
 * entry whose lines touch no money location cannot have moved money, which is
 * the spec's own example ("Money on hand: no change") and the case that
 * genuinely confuses people: recording a bill raises what you owe and leaves
 * your bank untouched, and someone who does not know that goes looking for
 * the missing payment.
 *
 * Everything else a reassuring sentence might claim — "your profit is
 * unchanged", "your stock is unchanged" — would require knowing what the
 * accounts mean, which is the engine's job and not this component's. The list
 * is therefore short on purpose. It is better to say nothing than to promise
 * something did not move without having been told so.
 */
function unchangedFacts(explanation: EntryExplanationDto): string[] {
  const touchedMoney =
    explanation.lines.some((line) => line.moneyAccountId !== null) ||
    explanation.balances.some((balance) => balance.scope === 'MONEY_LOCATION');

  if (!touchedMoney) {
    return ['Money on hand — no change. Nothing moved in or out of the places you keep money.'];
  }
  return [];
}

export function EntryConfirmation({
  entryId,
  onDone,
  doneLabel = 'Done',
  onRecordSomethingElse,
  className,
}: EntryConfirmationProps) {
  const isSimple = useIsSimpleMode();

  /**
   * CP-04 leaves the panel explaining a *different* entry than the one it was
   * handed: once a correction is posted, the correction is what most recently
   * happened to the books, and CP-01 says the panel explains what is stored.
   * So it re-points at the correction rather than congratulating the reader on
   * an undo whose own consequences it then hides.
   */
  const [shownEntryId, setShownEntryId] = useState(entryId);
  useEffect(() => setShownEntryId(entryId), [entryId]);

  const { data: explanation, isPending, isError, error } = useEntryExplanation(shownEntryId);
  const [detailOpen, setDetailOpen] = useState(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const reverseMutation = useReverseJournalEntry();

  function handleCorrect() {
    reverseMutation.mutate(
      { id: shownEntryId },
      {
        onSuccess: (result) => {
          setCorrectionOpen(false);
          setDetailOpen(false);
          setShownEntryId(result.reversalOfOriginal.id);
        },
        // On failure the dialog stays open and grows the backend's own reason
        // (below) — F-11: this component never decides what may be corrected.
      },
    );
  }

  if (isPending) {
    return (
      <Frame live="">
        <Card className={className} aria-busy="true" aria-label="Working out what that did">
          <CardHeader className="gap-3">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-7 w-3/4" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </CardContent>
        </Card>
      </Frame>
    );
  }

  if (isError) {
    // Inline and in the destructive colour, never a toast (§11.2 / F-04). The
    // record itself is safe — saying so is the whole point, because the
    // founder's real question is "did my entry survive?".
    return (
      <Frame live="Your entry was recorded, but the summary could not load.">
        <Card className={className}>
          <CardContent className="pt-6">
            <Alert variant="destructive">
              <AlertDescription>
                Your entry was recorded, but we could not put together the summary of what it did.
                {error instanceof Error ? ` (${error.message})` : ''} You can open it below and it
                will still be there.
              </AlertDescription>
            </Alert>
            <div className="mt-4">
              <Button asChild variant="outline" className="min-h-[44px]">
                <Link to={`/journal/${shownEntryId}`}>Open the full record</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </Frame>
    );
  }

  const { headline, notes, balances, lines, moneyLocationName, categoryName, party } = explanation;
  const unchanged = unchangedFacts(explanation);
  const isCorrection = explanation.entryType === 'REVERSAL';

  return (
    <Frame
      live={`Saved. ${headline.text.replace('{amount}', headline.amount ? formatMoney(headline.amount) : '')}`}
    >
      <Card className={className}>
        <CardHeader className="gap-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {/* A-03/§17: the tick never carries the meaning on its own. */}
            <span className="text-sm font-medium">Saved</span>
          </div>
          <h2 className="text-2xl font-semibold leading-snug text-foreground">
            <ExplainedSentence sentence={headline} />
          </h2>
          <p className="text-xs text-muted-foreground">
            Filed as {explanation.referenceNumber} on{' '}
            {new Date(explanation.date).toLocaleDateString()}
          </p>
        </CardHeader>

        <CardContent className="space-y-6">
          {(moneyLocationName || categoryName || party) && (
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {moneyLocationName && <Fact label="Where the money is" value={moneyLocationName} />}
              {categoryName && <Fact label="What it was for" value={categoryName} />}
              {party && <Fact label="Who it was with" value={party.name} />}
            </dl>
          )}

          {notes.map((note) => (
            <Alert key={note}>
              <Info className="h-4 w-4" aria-hidden="true" />
              <AlertDescription>{note}</AlertDescription>
            </Alert>
          ))}

          {balances.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">What changed</h3>
              <ul className="space-y-3">
                {balances.map((balance) => {
                  const movement = movementFor(balance, lines);
                  return (
                    <li
                      key={`${balance.scope}-${balance.moneyAccountId ?? balance.accountId}`}
                      className="text-sm text-foreground"
                    >
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-medium">{balance.name}</span>
                        {movement && (
                          <>
                            <span className="text-muted-foreground">
                              {movement.direction === 'UP' ? 'went up by' : 'went down by'}{' '}
                              <span className="tabular-nums">{formatMoney(movement.amount)}</span>
                            </span>
                            <span aria-hidden="true" className="text-muted-foreground">
                              →
                            </span>
                          </>
                        )}
                        <span className="text-muted-foreground">
                          now{' '}
                          <span className="font-medium tabular-nums text-foreground">
                            {formatMoney(balance.balance)}
                          </span>
                        </span>
                      </div>
                      <p className="text-muted-foreground">
                        <ExplainedSentence
                          sentence={balance.sentence}
                          amountClassName="font-medium"
                        />
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {unchanged.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">What didn't change</h3>
              <ul className="space-y-1.5">
                {unchanged.map((fact) => (
                  <li key={fact} className="text-sm text-muted-foreground">
                    {fact}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/*
            "Explain this" (FR-33, FR-182: "what did this do to my books?").
            Built as a plain button-plus-region rather than a Radix
            disclosure because no Collapsible primitive exists in this design
            system, and adding a dependency for one toggle would be a bigger
            change than the feature.
          */}
          <section>
            <button
              type="button"
              onClick={() => setDetailOpen((open) => !open)}
              aria-expanded={detailOpen}
              aria-controls={`entry-explanation-detail-${shownEntryId}`}
              className={cn(
                'flex min-h-[44px] w-full items-center justify-between rounded-lg border border-border px-3',
                'text-sm font-medium text-foreground transition-colors hover:bg-accent/50',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              )}
            >
              Explain this
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', detailOpen && 'rotate-180')}
                aria-hidden="true"
              />
            </button>

            <div
              id={`entry-explanation-detail-${shownEntryId}`}
              hidden={!detailOpen}
              className="mt-3 space-y-2"
            >
              <p className="text-sm text-muted-foreground">Here is everything this changed.</p>
              <ul className="space-y-1.5">
                {lines.map((line) => (
                  <li key={line.lineId} className="text-sm text-foreground">
                    <ExplainedSentence sentence={line.sentence} />
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {onDone && (
              <Button onClick={onDone} className="min-h-[44px]">
                {doneLabel}
              </Button>
            )}
            {onRecordSomethingElse && (
              <Button variant="outline" onClick={onRecordSomethingElse} className="min-h-[44px]">
                Record something else
              </Button>
            )}
            {/*
              The accountant's view stays one click away and is never in the
              way (CP-03, PRD U6). Named for what it shows rather than for what
              it is called internally — and named twice over, because
              substituting a term into one sentence is what produced "View full
              what we recorded" the last time it was tried (§13.3).
            */}
            <Button asChild variant="outline" className="min-h-[44px]">
              <Link to={`/journal/${explanation.entryId}`}>
                {isSimple ? 'See the bookkeeping detail' : 'Open the full entry'}
              </Link>
            </Button>
            {/*
              CP-04. Offered here, described as a correction, never as a
              delete. Whether this particular entry may be corrected is the
              backend's answer, not this component's (F-11) — the one case
              decided here is that a correction cannot itself be corrected,
              because that is a property of the entry already on screen.
            */}
            {!isCorrection && (
              <Button
                variant="ghost"
                className="min-h-[44px]"
                onClick={() => setCorrectionOpen(true)}
              >
                <Undo2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                {isSimple ? 'Undo this with a correction' : 'Reverse this entry'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={correctionOpen}
        onOpenChange={(open) => {
          setCorrectionOpen(open);
          if (!open) reverseMutation.reset();
        }}
        title={isSimple ? 'Undo this?' : 'Reverse this entry?'}
        description={
          (isSimple
            ? `Nothing is deleted. We record a correction that cancels ${explanation.referenceNumber} out, so both it and the correction stay on the record — that is what makes your books trustworthy. The correction is permanent and cannot itself be undone.`
            : `This posts a reversing entry that exactly cancels ${explanation.referenceNumber}. The original entry is never edited or deleted — this is permanent and cannot itself be reversed.`) +
          (reverseMutation.isError
            ? ` ${
                reverseMutation.error instanceof Error
                  ? reverseMutation.error.message
                  : 'Could not correct this entry.'
              }`
            : '')
        }
        confirmLabel={isSimple ? 'Record the correction' : 'Reverse entry'}
        loading={reverseMutation.isPending}
        onConfirm={handleCorrect}
      />
    </Frame>
  );
}

/**
 * The stable shell. Its only job is that the `role="status"` region exists at
 * the same place in the tree in all three branches, so the announcement fires
 * when the text inside it changes rather than when the element appears (A-07).
 */
function Frame({ live, children }: { live: string; children: React.ReactNode }) {
  return (
    <>
      <p role="status" className="sr-only">
        {live}
      </p>
      {children}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}
