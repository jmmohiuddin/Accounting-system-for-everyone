import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { useMode } from '@/mode';

/**
 * "This screen can only be said in bookkeeping words" — the in-place
 * refusal, for a screen that is not a statement.
 *
 * ── Why this exists beside `mode/accounting-only-route.tsx` ────────────
 *
 * That file owns the pattern and the reasoning, and this follows it
 * exactly: refuse in place, keep the URL, explain in the reader's own
 * vocabulary, and offer the mode switch as the way through (§2.4 — "the
 * invitation, not the demand"). What it cannot supply is the copy. Its
 * `AccountingOnlyNotice` says the screen "lays every category out in the
 * two-column form a bookkeeper checks" and points the reader at the
 * Balance Sheet and Income Statement for the same figures — true of a
 * trial balance, false of a close checklist, a release schedule or a loan
 * repayment plan.
 *
 * So the refusal is parameterised on the one sentence that differs, and
 * every caller supplies a sentence true of its own screen. A shared panel
 * with an untrue explanation would be worse than no panel: the reader is
 * being told why they cannot see something, and that is precisely the
 * moment not to guess.
 *
 * ── Why it never names what it is refusing ─────────────────────────────
 *
 * Every word here is checked by the V-01 guard. Naming the screen would
 * leak the exact term the refusal exists to keep off it — so the panel
 * describes what the screen *does* instead, and each caller's `what`
 * sentence has to clear the same bar. `describeTier1Violations` in each
 * page's test is what actually enforces that.
 */
export interface AccountingOnlyPanelProps {
  /**
   * One sentence, true of THIS screen, saying what it does and why there
   * is no plain-language version of it. No Tier 1 vocabulary.
   */
  what: string;
}

export function AccountingOnlyPanel({ what }: AccountingOnlyPanelProps) {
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
