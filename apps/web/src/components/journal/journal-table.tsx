import { Link, useNavigate } from 'react-router-dom';
import type { JournalEntryDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { EntryTypeBadge } from './entry-type-badge.js';

/**
 * Every row is keyboard/screen-reader reachable via a real `<Link>` on the
 * reference number (natural Tab order, no custom ARIA role/keydown needed
 * for correctness) — the row-level `onClick` is a mouse-only convenience
 * layered on top, not the only way in.
 *
 * Two rules this table used to break:
 *
 * **§7.3 dates.** It formatted with `toLocaleDateString(undefined, …)` and no
 * `timeZone`. Entry dates arrive as UTC instants, so west of UTC that renders
 * the previous day — an entry dated 1 April shown as 31 March is not a
 * cosmetic bug on a ledger, it is the wrong period. `formatStatementDate` is
 * the one date formatter in the product that pins UTC, and it produces
 * §7.3's `17 Sep 2026` shape, so this table and a statement now agree.
 *
 * **R-01.** The description cell was `max-w-md truncate`: a financial row
 * silently cut off with an ellipsis. R-01 is explicit that a figure or a
 * field the reader cannot see is worse than one they must scroll to, so the
 * cell wraps instead. The `Table` primitive already supplies the horizontal
 * scroll region around it.
 */
export function JournalTable({ entries }: { entries: JournalEntryDto[] }) {
  const navigate = useNavigate();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Reference</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Description</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => (
          <TableRow
            key={entry.id}
            className="cursor-pointer"
            onClick={() => navigate(`/journal/${entry.id}`)}
          >
            <TableCell className="font-mono text-xs tabular-nums">
              <Link
                to={`/journal/${entry.id}`}
                className="rounded-sm underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                onClick={(e) => e.stopPropagation()}
              >
                {entry.referenceNumber}
              </Link>
            </TableCell>
            <TableCell>
              <EntryTypeBadge type={entry.entryType} />
            </TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground">
              {formatStatementDate(entry.entryDate)}
            </TableCell>
            <TableCell className="min-w-[16rem] whitespace-normal break-words">
              {entry.reason ?? '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
