import { Link } from 'react-router-dom';
import type { LedgerLineDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { Badge } from '@/components/ui/badge.js';
import { formatMoneyPlain } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements';

/**
 * The ledger table (FR-50) — an account's postings in date order, each with
 * a running balance and the other side of its entry.
 *
 * ── The three columns that make this a ledger ──────────────────────────
 *
 * Take away the opening-balance row, the running balance, or the
 * counter-account and what is left is a filtered list of entries, which is
 * what this screen had before and what the drill path stopped at.
 *
 * **The opening balance is a ROW, not a caption.** A reader following the
 * balance column down needs the number the column starts from to be in the
 * column, at the top, in the same units and the same alignment. Written
 * above the table as prose it is a different reading task, and the first
 * running balance then looks like it came from nowhere.
 *
 * **Every figure comes from the API.** Nothing here adds, subtracts or
 * accumulates (A6). The running balance in particular is the backend's,
 * because a total accumulated in the browser is right exactly once — on an
 * unfiltered, unsorted, complete page — and silently wrong on any other.
 *
 * **A split says it is a split.** Where an entry has more than one
 * counter-account the cell says so and lists them, rather than printing the
 * first and quietly asserting the payment was for one thing.
 *
 * ── Typography ─────────────────────────────────────────────────────────
 *
 * `numeric` is set on the three money columns and on nothing else (T-01 /
 * N-01): the account code and the reference number are identifiers, and
 * right-aligning them with tabular figures would line up digits that have
 * no arithmetic relationship. Money loses its currency symbol on the
 * repeated rows (N-05) — the header carries it once — and keeps the
 * parentheses convention for negatives (N-03).
 */
export interface LedgerTableProps {
  /** Prose naming what this table is (A-06). */
  caption: string;
  summary?: string;
  openingBalance: string;
  openingLabel: string;
  lines: LedgerLineDto[];
  closingBalance: string;
  closingLabel: string;
  totalDebits: string;
  totalCredits: string;
  /** Where a row's entry lives, so the drill path can continue past the
   * ledger to the entry and from there to what produced it. */
  entryHref?: (line: LedgerLineDto) => string;
  /** §2.1 — an account code may never reach a Simple-mode reader. */
  showAccountCodes?: boolean;
}

export function LedgerTable({
  caption,
  summary,
  openingBalance,
  openingLabel,
  lines,
  closingBalance,
  closingLabel,
  totalDebits,
  totalCredits,
  entryHref = (line) => `/journal/${line.entryId}`,
  showAccountCodes = true,
}: LedgerTableProps) {
  return (
    <Table
      caption={caption}
      summary={summary}
      // T-08: a ledger is long by nature — an account's whole year is
      // hundreds of rows — so the header has to stay put while it scrolls.
      stickyHeader
      frozenFirstColumn
      containerClassName="rounded-md border border-border"
      className="min-w-[860px]"
    >
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Reference</TableHead>
          <TableHead>Other side of the entry</TableHead>
          <TableHead numeric>Debit ৳</TableHead>
          <TableHead numeric>Credit ৳</TableHead>
          <TableHead numeric>Balance ৳</TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        {/* The opening balance, in the balance column where a reader
            following that column down will find it. */}
        <TableRow className="bg-muted/40">
          <TableCell colSpan={3} className="font-medium text-foreground">
            {openingLabel}
          </TableCell>
          <TableCell numeric className="text-muted-foreground">
            —
          </TableCell>
          <TableCell numeric className="text-muted-foreground">
            —
          </TableCell>
          <TableCell numeric className="font-medium">
            {formatMoneyPlain(openingBalance)}
          </TableCell>
        </TableRow>

        {lines.map((line) => (
          <TableRow key={line.lineId}>
            <TableCell className="whitespace-nowrap">
              {formatStatementDate(line.entryDate)}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <Link
                to={entryHref(line)}
                className="font-mono text-sm text-primary underline-offset-4 hover:underline"
              >
                {line.referenceNumber}
              </Link>
              {line.isAdjusting && (
                <Badge variant="outline" className="ml-2">
                  Adjusting
                </Badge>
              )}
              {line.isClosing && (
                <Badge variant="outline" className="ml-2">
                  Closing
                </Badge>
              )}
            </TableCell>
            <TableCell>
              <CounterAccountCell line={line} showAccountCodes={showAccountCodes} />
            </TableCell>
            <TableCell numeric>
              {line.debit === '0.00' ? '' : formatMoneyPlain(line.debit)}
            </TableCell>
            <TableCell numeric>
              {line.credit === '0.00' ? '' : formatMoneyPlain(line.credit)}
            </TableCell>
            <TableCell numeric>{formatMoneyPlain(line.runningBalance)}</TableCell>
          </TableRow>
        ))}
      </TableBody>

      {/* T-04: the double rule marks the figures as final. The two column
          totals and the closing balance are the API's, never summed here. */}
      <TableFooter>
        <TableRow>
          <TableCell colSpan={3}>{closingLabel}</TableCell>
          <TableCell numeric>{formatMoneyPlain(totalDebits)}</TableCell>
          <TableCell numeric>{formatMoneyPlain(totalCredits)}</TableCell>
          <TableCell numeric>{formatMoneyPlain(closingBalance)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/**
 * The counter-account cell.
 *
 * One account is named. Several are named too — all of them — with the row
 * saying outright that the entry was split, because "Split" alone tells the
 * reader there is something they cannot see and leaves them to go and find
 * it, and naming only the first tells them something untrue.
 */
function CounterAccountCell({
  line,
  showAccountCodes,
}: {
  line: LedgerLineDto;
  showAccountCodes: boolean;
}) {
  if (line.counterAccounts.length === 0) {
    return <span className="text-muted-foreground">{line.counterAccountSummary}</span>;
  }

  const names = line.counterAccounts.map((counter) => (
    <Link
      key={counter.accountId}
      to={`/chart-of-accounts/${counter.accountCode}`}
      className="text-primary underline-offset-4 hover:underline"
    >
      {showAccountCodes ? `${counter.accountCode} ${counter.accountName}` : counter.accountName}
    </Link>
  ));

  if (!line.isSplit) return names[0]!;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant="secondary">Split</Badge>
      {names.map((name, index) => (
        <span key={line.counterAccounts[index]!.accountId} className="whitespace-nowrap">
          {name}
          {index < names.length - 1 ? ',' : ''}
        </span>
      ))}
    </span>
  );
}
