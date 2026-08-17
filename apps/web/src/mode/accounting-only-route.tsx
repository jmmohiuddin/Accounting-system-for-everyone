import { Lock } from 'lucide-react';
import { Outlet, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { ACCOUNTING_ONLY_STATEMENT_ROUTES } from '@/components/statements/statement-mode.js';
import { useMode } from './mode-context.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Mode enforcement at the route boundary.
 * ══════════════════════════════════════════════════════════════════════
 *
 * A screen that cannot be spoken in Simple mode has to be refused
 * *somewhere*, and until this existed it was refused nowhere: the route
 * tree applied no mode gating at all, so a Simple-mode owner who typed,
 * bookmarked, or was linked to `/reports/trial-balance` landed on a page
 * headed "Trial Balance" with columns called Debit and Credit — four Tier 1
 * terms (§13.3) in the first thing they read.
 *
 * Hiding the link is necessary and not sufficient. Navigation decides what
 * a user *finds*; the route decides what a user *gets*, and URLs travel —
 * they are bookmarked, shared, restored by the browser and pasted into
 * chat. V-01a covers the first, and this covers the second.
 *
 * ── Which routes, and who decides ──────────────────────────────────────
 *
 * The list is `ACCOUNTING_ONLY_STATEMENT_ROUTES`, owned by the statements
 * module, and this file imports it rather than restating it. The statements
 * are the ones who know that "a trial balance without its two columns is
 * not a trial balance"; the mode system's job is only to act on it. A
 * second copy of the list here would be the classic way this rule rots —
 * a statement added to one list and not the other.
 *
 * ── The three ways to handle it, and why this one ──────────────────────
 *
 * 1. **Redirect** to a Simple-mode screen. Rejected: the URL is lost, so a
 *    bookmark silently resolves somewhere else, the back button bounces
 *    between the two, and the user is never told what happened. A redirect
 *    answers "where should you be" when the question is "what is this".
 * 2. **Render the page in Simple vocabulary.** Rejected by the spec itself:
 *    §2.1 hides ledger surfaces rather than paraphrasing them, and the
 *    doc comment on `ACCOUNTING_ONLY_STATEMENT_ROUTES` says outright that
 *    the screen "renders in Accounting vocabulary unconditionally". PRD §21
 *    lists Trial balance as an Accounting-mode page. A paraphrased trial
 *    balance would be a different, worse report wearing the same name.
 * 3. **Refuse in place, and explain.** What this does. The URL is kept, so
 *    the bookmark still points at the right screen; the reader is told, in
 *    their own vocabulary, what is behind it; and the way through is the
 *    mode switch they already have in the header.
 *
 * ── M-03, and why this is not withholding data ─────────────────────────
 *
 * M-03 forbids Accounting-only *data*, not Accounting-only *screens*. Every
 * figure a trial balance shows is on the Balance Sheet and the Income
 * Statement, both of which render in Simple wording and are linked from the
 * notice. Nothing here is a permission: M-07 keeps mode and rights
 * independent, and a single click of the header switch renders the page.
 * That click is the point — §2.4 calls the switch "the invitation, not the
 * demand".
 */

/** Does this path have to be refused in Simple mode? */
export function isAccountingOnlyRoute(pathname: string): boolean {
  return ACCOUNTING_ONLY_STATEMENT_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

/**
 * The refusal itself.
 *
 * Every word is checked by the V-01 guard, which is the whole reason it is
 * written the way it is: the notice may not name the report it is refusing,
 * because naming it would leak the exact term the refusal exists to keep
 * off the screen. So it describes what the screen does instead.
 */
export function AccountingOnlyNotice() {
  const { setMode } = useMode();

  return (
    <div className="mx-auto max-w-xl p-6">
      <div className="rounded-lg border border-border bg-card p-6 text-center">
        <Lock className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-foreground">
          This one is written for bookkeepers
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It lays every category out in the two-column form a bookkeeper checks, and there is no
          plain-language version of it that would still be the same check. Your own figures are all
          here — they are on <strong>What you own &amp; owe</strong> and{' '}
          <strong>What you made</strong>, in words rather than columns.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          If you want to see it as a bookkeeper does, switch how the app talks to you. You can
          switch back at any time and nothing about your figures changes.
        </p>
        <Button className="mt-4" onClick={() => setMode('ACCOUNTING')}>
          Show me the bookkeeping view
        </Button>
      </div>
    </div>
  );
}

/**
 * A layout route. Wrap the Accounting-only routes in it:
 *
 *     <Route element={<AccountingOnlyRoute />}>
 *       <Route path="reports/trial-balance" element={<TrialBalanceReportPage />} />
 *     </Route>
 *
 * It re-checks the *path* rather than trusting placement, so a route that
 * is wrapped but is not on the list still renders normally, and a route on
 * the list that someone moves out of the wrapper fails the coverage test in
 * `accounting-only-route.test.tsx` rather than quietly stopping being
 * gated.
 */
export function AccountingOnlyRoute() {
  const { mode } = useMode();
  const { pathname } = useLocation();

  if (mode === 'ACCOUNTING' || !isAccountingOnlyRoute(pathname)) {
    return <Outlet />;
  }
  return <AccountingOnlyNotice />;
}
