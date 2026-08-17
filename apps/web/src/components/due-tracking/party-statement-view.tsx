import { Link } from 'react-router-dom';
import type { AgingBucketDto } from '@nfos/shared';
import type { PartyStatementLineDto } from '@/api/endpoints/party-statements.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney, formatMoneyPlain } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { AGING_BUCKETS } from './aging-view-model.js';

/**
 * The body of a statement of account — the customer version and the
 * supplier version render the same table with different column words.
 *
 * ── The running balance is read, never computed ─────────────────────────
 *
 * `line.balance` is what the server said the balance was after that line.
 * This component never adds a charge to a previous balance, and that is the
 * whole discipline: a running balance recomputed in the browser is a second
 * opinion on the one figure a customer will dispute, and two opinions is
 * one too many (principle A6).
 *
 * ── No figure is coloured by its sign (C-01) ────────────────────────────
 *
 * A charge and a payment sit in two separate, labelled columns, so a reader
 * knows which is which from position and header rather than from red and
 * green. Both hold positive amounts. A closing balance that has gone into
 * credit — the customer has overpaid — is parenthesised (N-03) and stays
 * `--foreground`, because being in credit is a fact, not an error.
 *
 * They are deliberately NOT `formatSignedMoney`. N-03a reserves explicit
 * `+`/`−` for a change or variance column; these are two columns of
 * amounts, and signing them would say a payment of ৳ 5,000 was a decrease
 * of ৳ 5,000 in something unnamed.
 *
 * ── N-05 ────────────────────────────────────────────────────────────────
 *
 * The three money columns carry their currency in the header, so the
 * repeated rows drop the symbol and keep their digits aligned. The totals
 * row and the summary figures above the table are figures in isolation and
 * keep it.
 */
export interface PartyStatementViewProps {
  /** "Charged" / "Billed to you" — what increases the balance. */
  chargeLabel: string;
  /** "Paid" / "You paid" — what reduces it. */
  paymentLabel: string;
  lines: PartyStatementLineDto[];
  openingBalance: string;
  closingBalance: string;
  totalCharges: string;
  totalPayments: string;
  aging: AgingBucketDto[];
  /** A-06 caption. */
  caption: string;
  /** The sentence under the closing figure — "Still owed to you", etc. */
  closingLabel: string;
  openingLabel: string;
}

const BUCKET_LABELS = new Map(AGING_BUCKETS.map((bucket) => [bucket.id, bucket.label]));

/** Where a statement line drills through to (D3/T-07). A line with no
 * document behind it — the opening balance — is plain text rather than a
 * dead link. */
function lineHref(line: PartyStatementLineDto): string | null {
  if (line.invoiceId) return `/invoices/${line.invoiceId}`;
  if (line.billId) return `/bills/${line.billId}`;
  return null;
}

export function PartyStatementView({
  chargeLabel,
  paymentLabel,
  lines,
  openingBalance,
  closingBalance,
  totalCharges,
  totalPayments,
  aging,
  caption,
  closingLabel,
  openingLabel,
}: PartyStatementViewProps) {
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatementFigure label={openingLabel} value={openingBalance} />
        <StatementFigure label={chargeLabel} value={totalCharges} />
        <StatementFigure label={paymentLabel} value={totalPayments} />
        <StatementFigure label={closingLabel} value={closingBalance} emphasis />
      </dl>

      <Table
        frozenFirstColumn
        caption={caption}
        summary="Every line in the order it happened. The last column is what was owed after that line, not the line's own amount."
      >
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead>What happened</TableHead>
            <TableHead numeric>{chargeLabel} (৳)</TableHead>
            <TableHead numeric>{paymentLabel} (৳)</TableHead>
            <TableHead numeric>Balance (৳)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line, index) => {
            const href = lineHref(line);
            return (
              // The API does not give a statement line an id of its own —
              // one document can legitimately produce two lines — so the
              // key is the position in a list that is already ordered.
              <TableRow key={`${line.kind}-${line.reference}-${index}`}>
                <TableCell className="text-muted-foreground">
                  {formatStatementDate(line.date)}
                </TableCell>
                <TableCell>
                  {href ? (
                    <Link to={href} className="font-medium hover:underline">
                      {line.reference}
                    </Link>
                  ) : (
                    <span className="font-medium">{line.reference}</span>
                  )}
                </TableCell>
                <TableCell>{line.description}</TableCell>
                <TableCell numeric>
                  {line.charge === null ? '' : formatMoneyPlain(line.charge)}
                </TableCell>
                <TableCell numeric>
                  {line.payment === null ? '' : formatMoneyPlain(line.payment)}
                </TableCell>
                <TableCell numeric>{formatMoneyPlain(line.balance)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3}>Total</TableCell>
            <TableCell numeric>{formatMoneyPlain(totalCharges)}</TableCell>
            <TableCell numeric>{formatMoneyPlain(totalPayments)}</TableCell>
            <TableCell numeric>{formatMoneyPlain(closingBalance)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">
          How late the {formatMoney(closingBalance)} is
        </h2>
        <Table caption="The closing balance split by how far past its due date each part is.">
          <TableHeader>
            <TableRow>
              {aging.map((bucket) => (
                <TableHead key={bucket.label} numeric>
                  {BUCKET_LABELS.get(bucket.label) ?? bucket.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              {aging.map((bucket) => (
                <TableCell key={bucket.label} numeric>
                  {formatMoney(bucket.amount)}
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
      </section>
    </div>
  );
}

/** A figure in isolation (N-05: keeps its symbol) with its own label, as a
 * real `<dt>`/`<dd>` pair so a screen reader reads the label with the
 * number rather than the two as unrelated text. */
function StatementFigure({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border p-4">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      {/* C-01: emphasis is weight and size, never colour. */}
      <dd
        className={
          emphasis
            ? 'mt-1 text-2xl font-semibold tabular-nums text-foreground'
            : 'mt-1 text-xl tabular-nums text-foreground'
        }
      >
        {formatMoney(value)}
      </dd>
    </div>
  );
}
