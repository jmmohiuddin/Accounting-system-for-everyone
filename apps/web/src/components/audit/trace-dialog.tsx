import type { AuditEventDto } from '@nfos/shared';
import { ShieldCheck } from 'lucide-react';
import { useEntityAuditTrail } from '@/query';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { EmptyState } from '@/components/empty-state.js';
import { useMode, type Mode } from '@/mode';
import { eventLabel } from './event-labels.js';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** First 8 / last 8 hex chars — enough to visually confirm two hashes
 * differ or a chain link matches, without a 64-character wall of text
 * dominating the dialog. The full value is still in the `title` attribute
 * for anyone who wants to copy it exactly. */
function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…${hash.slice(-8)}`;
}

/**
 * The dialog's own copy, in both vocabularies.
 *
 * The chain rows are shown in BOTH modes, deliberately. They are the whole
 * point of Trace — M-03 forbids Accounting-only data, and "this record is
 * sealed and here is the seal" is a claim a Simple-mode owner is entitled
 * to check. What changes is what the three rows are CALLED: "Hash" and
 * "Links from" name the mechanism, and a reader who has not met a hash
 * chain needs to be told what they are looking at instead.
 */
const COPY: Record<Mode, { description: string; position: string; seal: string; links: string }> = {
  ACCOUNTING: {
    description: 'Every recorded action for this entry, in a tamper-evident hash chain.',
    position: 'Chain position',
    seal: 'Hash',
    links: 'Links from',
  },
  SIMPLE: {
    description:
      'Everything that has ever happened to this record. Each one is sealed to the one before ' +
      'it, so a change made afterwards cannot be hidden.',
    position: 'Number in the sealed history',
    seal: 'Its seal',
    links: 'Sealed to',
  },
};

function AuditEventRow({ event, mode }: { event: AuditEventDto; mode: Mode }) {
  const copy = COPY[mode];
  return (
    <li className="space-y-1 border-l-2 border-border py-2 pl-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {/* Never `?? event.eventType`. The raw key is meaningless to the
            reader, and in Simple mode `journal.posted` renders two banned
            words at once — see event-labels.ts. */}
        <span className="text-sm font-medium text-foreground">
          {eventLabel(event.eventType, mode)}
        </span>
        <span className="text-xs text-muted-foreground">{formatDateTime(event.occurredAt)}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <dt>{copy.position}</dt>
        <dd className="font-mono">#{event.sequence}</dd>
        <dt>{copy.seal}</dt>
        <dd className="font-mono" title={event.hash}>
          {shortHash(event.hash)}
        </dd>
        <dt>{copy.links}</dt>
        <dd className="font-mono" title={event.prevHash ?? undefined}>
          {event.prevHash
            ? shortHash(event.prevHash)
            : mode === 'SIMPLE'
              ? '(the very first record)'
              : '(chain start)'}
        </dd>
      </dl>
    </li>
  );
}

/**
 * Trace (Architecture §22 AT-05): "any number anywhere can be tapped to
 * Trace — drilling to journal entries, then documents, then events. Three
 * taps, always." This dialog is the third tap — every audit event
 * recorded against one entity, in chronological order, with its position
 * in the tamper-evident hash chain visible. `entityType` is generic (any
 * value the backend's allowlist chains — see events/audit-chain.subscriber.ts) so
 * this one component serves every future consumer, not just Journal.
 */
export function TraceDialog({
  entityType,
  entityId,
  onOpenChange,
}: {
  entityType: string;
  entityId: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { mode } = useMode();
  const { data: events, isLoading } = useEntityAuditTrail(entityType, entityId ?? undefined);
  const chronological = events ? [...events].reverse() : undefined;

  return (
    <Dialog open={entityId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-foreground" aria-hidden="true" />
            <DialogTitle>Audit trail</DialogTitle>
          </div>
          {/* No "(Architecture §22)". A specification reference is an
              internal identifier too — it means nothing to the person
              reading the dialog, and it is not where they would look it
              up. The reasoning stays in this file's own comments. */}
          <DialogDescription>{COPY[mode].description}</DialogDescription>
        </DialogHeader>

        {isLoading && (
          <div className="space-y-2" role="status" aria-label="Loading audit trail">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}

        {chronological && chronological.length === 0 && (
          <EmptyState
            icon={ShieldCheck}
            title="No audit events found"
            description="This entry predates the audit trail, or nothing has been recorded for it yet."
          />
        )}

        {chronological && chronological.length > 0 && (
          <ul className="max-h-96 space-y-1 overflow-y-auto">
            {chronological.map((event) => (
              <AuditEventRow key={event.id} event={event} mode={mode} />
            ))}
          </ul>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
