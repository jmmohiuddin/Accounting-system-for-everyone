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
 */
export function AuditEventTable({ events }: { events: AuditEventDto[] }) {
  const { data: founders } = useFounders();
  const founderById = new Map((founders ?? []).map((f) => [f.id, f]));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-16">#</TableHead>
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
              <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                {event.sequence}
              </TableCell>
              <TableCell className="font-mono text-xs">{event.eventType}</TableCell>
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
