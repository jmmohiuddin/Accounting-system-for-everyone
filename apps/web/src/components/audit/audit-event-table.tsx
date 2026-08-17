import type { AuditEventDto } from '@nfos/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { useFounders } from '@/query';
import { eventLabel } from './event-labels.js';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…`;
}

/**
 * The raw hash-chain log (Architecture §22) — every founder-facing screen
 * elsewhere (Timeline, Journal) already shows the plain-language version;
 * this page is deliberately the technical view, one row per chained
 * domain event with its literal sequence/hash so a founder (or, someday,
 * an accountant doing due diligence) can see the tamper-evidence
 * structure itself, not just what happened.
 *
 * ── Why the event column carries BOTH names ────────────────────────────
 *
 * The raw `journal.posted` stays, because the filter above this table is
 * typed in exactly those strings and a technical view that hid the string
 * you have to type would be an odd kind of technical view. But it is a
 * name the software calls something internally, and it was the ONLY thing
 * in this column — so a reader had to already know the vocabulary to read
 * the log at all. The label leads and the identifier sits under it, which
 * is the order the reader needs them in.
 *
 * This table only ever renders in Accounting mode (the page refuses in
 * place otherwise), which is why the identifier can be shown here and must
 * not be in the Trace dialog.
 *
 * ── Why the header sticks ──────────────────────────────────────────────
 *
 * T-08. This is the longest table in the product — the log grows without
 * bound and a page is 25 rows of six columns, several of which are
 * indistinguishable hex. Scrolling past the header in a table of
 * `c4f1a9b2…` values leaves the reader with no way to tell which column
 * they are looking at.
 */
export function AuditEventTable({ events }: { events: AuditEventDto[] }) {
  const { data: founders } = useFounders();
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));

  return (
    <Table
      caption="Every recorded action, newest first"
      summary={
        'One row per recorded change. "#" is its position in the sealed chain and "Hash" is its ' +
        'seal — each seal is computed from the one before it, so an action edited or removed ' +
        'after the fact breaks every seal that follows and cannot be hidden. Each event shows ' +
        'the plain name first and the identifier the filter above accepts beneath it.'
      }
      stickyHeader
      containerClassName="rounded-md border border-border"
      className="min-w-[820px]"
    >
      <TableHeader>
        <TableRow>
          {/* A-06: the sequence column's heading is "#" on screen, which
              tells a screen-reader user nothing at all. */}
          <TableHead className="w-16" numeric>
            <span aria-hidden="true">#</span>
            <span className="sr-only">Position in the chain</span>
          </TableHead>
          <TableHead>Event</TableHead>
          <TableHead>Entity</TableHead>
          <TableHead>Founder</TableHead>
          <TableHead>When</TableHead>
          <TableHead>Hash</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((event) => {
          const founder = event.founderId ? founderById.get(event.founderId) : null;
          return (
            <TableRow key={event.id}>
              <TableCell numeric className="font-mono text-xs text-muted-foreground">
                {event.sequence}
              </TableCell>
              <TableCell>
                <span className="text-sm text-foreground">
                  {eventLabel(event.eventType, 'ACCOUNTING')}
                </span>
                <span className="block font-mono text-xs text-muted-foreground">
                  {event.eventType}
                </span>
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {event.entityType ? `${event.entityType}` : '—'}
              </TableCell>
              <TableCell className="text-muted-foreground">{founder?.name ?? '—'}</TableCell>
              <TableCell className="text-muted-foreground">
                {formatDateTime(event.occurredAt)}
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground" title={event.hash}>
                {shortHash(event.hash)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
