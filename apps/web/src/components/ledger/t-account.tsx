import { Link } from 'react-router-dom';
import type { TAccountDto, TAccountSideLineDto } from '@nfos/shared';
import { formatMoneyPlain } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements';
import { cn } from '@/lib/utils';

/**
 * The T-account (FR-51).
 *
 * ── What this draws, and why it is drawn rather than tabulated ─────────
 *
 * A T-account is the two-column form every bookkeeper learns first:
 * debits on the left, credits on the right, the opening balance brought
 * down on the side its account type belongs on, and the BALANCING figure
 * written on whichever side is short so the two columns rule off to the
 * same total. That last figure is the whole point of the shape — it is how
 * a reader *sees* which way an account sits instead of being told — and it
 * is why this is not simply the ledger table with two columns.
 *
 * ── Every figure comes from the API ────────────────────────────────────
 *
 * Which side each posting goes on, which side balances, both column totals
 * and the closing figure are all computed server-side (A6). Deciding the
 * balancing side in the browser would put the same accounting judgement in
 * two places, and the two would eventually disagree on the one account
 * where it mattered.
 *
 * ── Two columns, one table ─────────────────────────────────────────────
 *
 * It is a single `<table>` with a four-column grid — label, amount, label,
 * amount — rather than two tables side by side. Two tables would let the
 * rows of the two sides drift out of alignment and would tell a screen
 * reader they are unrelated, when the entire meaning of the form is that
 * they are two halves of one account. The centre rule is drawn with a
 * border, which is what a hand-drawn T is.
 */
export interface TAccountProps {
  tAccount: TAccountDto;
  /** §2.1 — an account code may never reach a Simple-mode reader. */
  showAccountCodes?: boolean;
  className?: string;
}

export function TAccount({ tAccount, showAccountCodes = true, className }: TAccountProps) {
  const rowCount = Math.max(tAccount.debits.length, tAccount.credits.length);
  const heading = showAccountCodes
    ? `${tAccount.accountCode} ${tAccount.accountName}`
    : tAccount.accountName;

  return (
    <div className={cn('space-y-3', className)}>
      <table
        className="w-full caption-bottom border-collapse text-sm"
        // A-06: a screen reader is told what the shape is before it is
        // read out, because "Balance c/d 7,850.00" on its own means
        // nothing without the form around it.
        aria-describedby={`t-account-${tAccount.accountId}-verdict`}
      >
        <caption className="mb-2 text-left">
          <span className="block text-base font-semibold text-foreground">{heading}</span>
          <span className="block text-xs text-muted-foreground">
            Debits on the left, credits on the right. The balance is carried down on whichever side
            is short, so both columns come to the same total.
          </span>
        </caption>

        <thead>
          <tr className="border-b-2 border-foreground">
            <th
              scope="col"
              colSpan={2}
              className="px-2 pb-1 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Debit
            </th>
            <th
              scope="col"
              colSpan={2}
              className="border-l-2 border-foreground px-2 pb-1 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Credit
            </th>
          </tr>
        </thead>

        <tbody>
          {Array.from({ length: rowCount }, (_, index) => (
            <tr key={index} className="align-top">
              <SideCells row={tAccount.debits[index]} />
              <SideCells row={tAccount.credits[index]} side="credit" />
            </tr>
          ))}
          {rowCount === 0 && (
            <tr>
              <td colSpan={4} className="px-2 py-6 text-center text-sm text-muted-foreground">
                Nothing was posted to this account in this period, and it carried no balance into it
                — so there is nothing to draw.
              </td>
            </tr>
          )}
        </tbody>

        {/* The ruled-off totals. Equal by construction, which is the claim
            the double rule makes. */}
        <tfoot className="border-t-[1.5px] border-t-foreground font-semibold">
          <tr>
            <th scope="row" className="px-2 py-1 text-left">
              Total
            </th>
            <td className="border-b-4 border-b-foreground px-2 py-1 text-right tabular-nums [border-bottom-style:double]">
              {formatMoneyPlain(tAccount.debitTotal)}
            </td>
            <th scope="row" className="border-l-2 border-foreground px-2 py-1 text-left">
              Total
            </th>
            <td className="border-b-4 border-b-foreground px-2 py-1 text-right tabular-nums [border-bottom-style:double]">
              {formatMoneyPlain(tAccount.creditTotal)}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* The verdict in words, from the API — a reader should not have to
          work out which side an account closed on by comparing two
          columns, and an abnormal balance says so here in as many words. */}
      <p id={`t-account-${tAccount.accountId}-verdict`} className="text-sm text-muted-foreground">
        {tAccount.verdict}
      </p>
    </div>
  );
}

function SideCells({
  row,
  side = 'debit',
}: {
  row?: TAccountSideLineDto;
  side?: 'debit' | 'credit';
}) {
  const rule = side === 'credit' ? 'border-l-2 border-foreground' : '';

  if (!row) {
    // An empty half-row, not an omitted one: the two sides are one table,
    // and a missing cell would shift the column beneath it.
    return (
      <>
        <td className={cn('px-2 py-1', rule)} />
        <td className="px-2 py-1" />
      </>
    );
  }

  const isBalanceRow = row.entryId === null;

  return (
    <>
      <td className={cn('px-2 py-1', rule)}>
        <span className={cn('block', isBalanceRow && 'italic text-muted-foreground')}>
          {row.label}
        </span>
        {row.entryDate && row.entryId && (
          <Link
            to={`/journal/${row.entryId}`}
            className="block font-mono text-xs text-primary underline-offset-4 hover:underline"
          >
            {formatStatementDate(row.entryDate)}
            {row.referenceNumber ? ` · ${row.referenceNumber}` : ''}
          </Link>
        )}
      </td>
      <td
        className={cn(
          'px-2 py-1 text-right tabular-nums',
          isBalanceRow && 'italic text-muted-foreground',
        )}
      >
        {formatMoneyPlain(row.amount)}
      </td>
    </>
  );
}
