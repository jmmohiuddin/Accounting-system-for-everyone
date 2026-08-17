import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoneyPlain } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { useCreditNotes } from '@/query/hooks/use-credit-notes.js';
import type { CreditNoteKind } from '@/api/endpoints/credit-notes.js';

/**
 * What has been taken off an invoice without any money arriving — the
 * reader for FR-74 and FR-77.
 *
 * ── Why the heading is not "Credit notes" ───────────────────────────────
 *
 * Two reasons, and they point the same way. `tier1-terms.ts` allows the
 * singular phrase "credit note" in Simple mode and nothing else, so the
 * plural would leak the word `credit` on its own on every invoice page in
 * the product. And separately, "amounts taken off this invoice" is what a
 * shop owner is actually looking for; the term is named once underneath, in
 * the singular, so the vocabulary stays available (V-02) without the
 * heading depending on the reader already knowing it.
 *
 * ── The list endpoint does not exist yet ────────────────────────────────
 *
 * `POST /invoices/:id/credit-notes` is live; there is no GET beside it. So
 * a failure here is a missing capability rather than a broken page, and it
 * says exactly that in one quiet line instead of raising the destructive
 * alert a real load failure deserves (C-03 reserves alarm for a failed
 * integrity check). The moment the route lands this becomes a table with
 * no other change.
 */
const KIND_LABELS: Record<CreditNoteKind, string> = {
  BAD_DEBT_WRITE_OFF: 'They were not going to pay',
  SALES_RETURN: 'They sent the work back',
  SALES_DISCOUNT: 'You agreed to take less',
};

export function CreditNoteList({ invoiceId }: { invoiceId: string }) {
  const notes = useCreditNotes(invoiceId);

  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Amounts taken off this invoice</h2>
        <p className="text-sm text-muted-foreground">
          Money the customer no longer owes, without any of it having been paid. Each one is a
          credit note.
        </p>
      </div>

      {notes.isLoading && (
        <Skeleton className="h-10 w-full" role="status" aria-label="Loading what came off" />
      )}

      {notes.isError && (
        <p className="text-sm text-muted-foreground">
          Anything already taken off this invoice can&apos;t be listed here yet.
        </p>
      )}

      {notes.data && notes.data.length === 0 && (
        <p className="text-sm text-muted-foreground">Nothing has been taken off this invoice.</p>
      )}

      {notes.data && notes.data.length > 0 && (
        <Table caption="Every amount taken off this invoice, and why.">
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>What happened</TableHead>
              <TableHead>Why</TableHead>
              <TableHead numeric>Amount (৳)</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {notes.data.map((note) => (
              <TableRow key={note.id}>
                <TableCell className="text-muted-foreground">
                  {formatStatementDate(note.noteDate)}
                </TableCell>
                <TableCell>{KIND_LABELS[note.kind] ?? note.kind}</TableCell>
                <TableCell className="text-muted-foreground">{note.reason}</TableCell>
                <TableCell numeric>{formatMoneyPlain(note.amount)}</TableCell>
                <TableCell>
                  <Link
                    to={`/journal/${note.journalEntryId}`}
                    className="text-sm text-muted-foreground hover:underline"
                  >
                    View entry
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
