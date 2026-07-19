import { Link } from 'react-router-dom';
import type { TimelineEntryDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { EntryTypeBadge } from '@/components/journal/entry-type-badge.js';
import { useFounders } from '@/query';
import { formatSignedMoney, directionFromAmount } from '@/lib/format-money.js';
import { cn } from '@/lib/utils.js';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * The full audit table — every field shown is a raw backend field from
 * `TimelineEntryDto` (Architecture TL-08 suppression already applied
 * server-side); nothing here derives a fact the backend didn't already
 * compute. A row's reference number links straight to the same entry's
 * full Journal detail (Timeline and Journal share entry identity: a
 * `TimelineEntryDto.id` IS a `JournalEntryDto.id`); clicking anywhere
 * else on the row opens this module's own plain-language Event Detail.
 */
export function TimelineTable({
  entries,
  onSelect,
}: {
  entries: TimelineEntryDto[];
  onSelect: (entry: TimelineEntryDto) => void;
}) {
  const { data: founders } = useFounders();
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Reference</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Founder</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          const founder = entry.founderId ? founderById.get(entry.founderId) : null;
          return (
            <TableRow key={entry.id} className="cursor-pointer" onClick={() => onSelect(entry)}>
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
              <TableCell className="text-muted-foreground">{formatDate(entry.date)}</TableCell>
              <TableCell className="max-w-md truncate">{entry.description}</TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              <TableCell
                className={cn(
                  'text-right tabular-nums font-medium',
                  directionFromAmount(entry.amount) === 'in' &&
                    'text-emerald-600 dark:text-emerald-500',
                )}
              >
                {entry.amount === null ? '—' : formatSignedMoney(entry.amount)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
