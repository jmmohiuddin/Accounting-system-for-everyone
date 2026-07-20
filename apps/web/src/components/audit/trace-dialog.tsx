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

const EVENT_LABELS: Partial<Record<string, string>> = {
  'journal.posted': 'Posted',
  'journal.reversed': 'Reversed',
  'money-account.created': 'Created',
  'money-account.archived': 'Archived',
  'money-account.renamed': 'Renamed',
  'founder.updated': 'Founder settings changed',
  'tag.created': 'Tag created',
  'tag.renamed': 'Tag renamed',
  'tag.archived': 'Tag archived',
  'tag.attached': 'Tag attached',
  'tag.detached': 'Tag detached',
  'auth.login.succeeded': 'Signed in',
  'auth.login.failed': 'Sign-in attempt failed',
  'auth.logout': 'Signed out',
};

function AuditEventRow({ event }: { event: AuditEventDto }) {
  return (
    <li className="space-y-1 border-l-2 border-border py-2 pl-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-foreground">
          {EVENT_LABELS[event.eventType] ?? event.eventType}
        </span>
        <span className="text-xs text-muted-foreground">{formatDateTime(event.occurredAt)}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <dt>Chain position</dt>
        <dd className="font-mono">#{event.sequence}</dd>
        <dt>Hash</dt>
        <dd className="font-mono" title={event.hash}>
          {shortHash(event.hash)}
        </dd>
        <dt>Links from</dt>
        <dd className="font-mono" title={event.prevHash ?? undefined}>
          {event.prevHash ? shortHash(event.prevHash) : '(chain start)'}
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
          <DialogDescription>
            Every recorded action for this entry, in a tamper-evident hash chain (Architecture §22).
          </DialogDescription>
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
              <AuditEventRow key={event.id} event={event} />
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
