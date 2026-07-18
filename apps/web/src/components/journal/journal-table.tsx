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
import { EntryTypeBadge } from './entry-type-badge.js';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Every row is keyboard/screen-reader reachable via a real `<Link>` on the
 * reference number (natural Tab order, no custom ARIA role/keydown needed
 * for correctness) — the row-level `onClick` is a mouse-only convenience
 * layered on top, not the only way in.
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
            <TableCell className="text-muted-foreground">{formatDate(entry.entryDate)}</TableCell>
            <TableCell className="max-w-md truncate">{entry.reason ?? '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
