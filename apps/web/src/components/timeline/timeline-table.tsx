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
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { formatSignedMoney, directionFromAmount, NOT_MEANINGFUL } from '@/lib/format-money.js';

/**
 * The word that carries the direction, so the figure never has to be
 * coloured to mean anything (C-01/D6/A-03).
 */
const DIRECTION_WORD: Record<'in' | 'out' | 'neutral', string> = {
  in: 'in',
  out: 'out',
  neutral: '',
};

/**
 * The full audit table — every field shown is a raw backend field from
 * `TimelineEntryDto` (Architecture TL-08 suppression already applied
 * server-side); nothing here derives a fact the backend didn't already
 * compute. A row's reference number links straight to the same entry's
 * full Journal detail (Timeline and Journal share entry identity: a
 * `TimelineEntryDto.id` IS a `JournalEntryDto.id`); clicking anywhere
 * else on the row opens this module's own plain-language Event Detail.
 *
 * ── C-01: money coming in was green, and now it is not ─────────────────
 *
 * The amount cell used to add `text-emerald-600` whenever the direction
 * was "in". `statement-table.tsx` and `aging-matrix.tsx` both refuse to do
 * this and say so in their own comments; this table was the last place in
 * the codebase still doing it.
 *
 * It is worth being precise about why, because "green means money arrived"
 * sounds harmless. C-01's rule is that a financial figure is never
 * coloured by its sign — profit is not green and loss is not red, because
 * a loss is a fact rather than an error, and a founder who sees red has
 * been told they did something wrong when they may simply have bought a
 * van. D6 adds the other half: colour is never the sole carrier of
 * meaning, so a reader who cannot distinguish the two, or who printed the
 * page, got no direction information at all. `formatSignedMoney` already
 * puts an explicit `+` or `−` on every figure (N-03a), and the row now
 * says the word as well.
 *
 * ── R-01: no truncation ────────────────────────────────────────────────
 *
 * The description cell was `max-w-md truncate` with no scroll region
 * around the table, so a long description was cut off with an ellipsis and
 * there was no way to see the rest of it. R-01 is explicit that a
 * financial table is never truncated and never silently drops content — a
 * figure or a description the reader cannot see is worse than one they
 * must scroll to. The table now scrolls sideways with its first column
 * frozen, and the description wraps.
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
    <Table
      caption="Everything that has been recorded, newest first."
      summary="One row per recorded event. The amount column shows money in with a plus and money out with a minus."
      frozenFirstColumn
    >
      <TableHeader>
        <TableRow>
          <TableHead>Reference</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Founder</TableHead>
          <TableHead numeric>Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          const founder = entry.founderId ? founderById.get(entry.founderId) : null;
          const direction = directionFromAmount(entry.amount);
          const directionWord = DIRECTION_WORD[direction];
          return (
            <TableRow key={entry.id} className="cursor-pointer" onClick={() => onSelect(entry)}>
              <TableCell className="font-mono text-xs tabular-nums">
                <Link
                  to={`/journal/${entry.id}`}
                  className="inline-flex min-h-11 items-center rounded-sm underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {entry.referenceNumber}
                </Link>
              </TableCell>
              <TableCell>
                <EntryTypeBadge type={entry.entryType} />
              </TableCell>
              {/* §7.3: `17 Sep 2026` in a table, from the one shared date
                  formatter. `toLocaleDateString(undefined, …)` used the
                  machine's own timezone with none pinned, which can render
                  an entry dated the 1st as the 31st of the month before —
                  and an entry date is the one field on this row that must
                  never move. */}
              <TableCell className="text-muted-foreground">
                {formatStatementDate(entry.date)}
              </TableCell>
              <TableCell>{entry.description}</TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              <TableCell numeric className="font-medium">
                {entry.amount === null ? (
                  NOT_MEANINGFUL
                ) : (
                  <>
                    {formatSignedMoney(entry.amount)}
                    {directionWord && (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        {directionWord}
                      </span>
                    )}
                  </>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
