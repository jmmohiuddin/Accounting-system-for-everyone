import { useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import type { TimelineEntryDto } from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { EntryTypeBadge } from '@/components/journal/entry-type-badge.js';
import { TraceDialog } from '@/components/audit/trace-dialog.js';
import { useFounder } from '@/query';
import { formatSignedMoney } from '@/lib/format-money.js';
import { useMode } from '@/mode';
import { RepeatEntryDialog } from './repeat-entry-dialog.js';
import { canOfferRepeat } from './repeat-source.js';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * The audit-trail view of one Timeline entry — every field is already
 * present on the `TimelineEntryDto` the list fetched (Architecture TL-08's
 * plain-language framing, computed server-side); this dialog performs no
 * extra fetch and no derivation of its own, only a richer layout than the
 * table row. The one exception is resolving `founderId` to a name, the
 * same `useFounder()` lookup every other screen in this app uses.
 *
 * "Trace" opens a SECOND, independent dialog (Architecture §22 AT-05) —
 * kept as a sibling of this one, not nested inside it, so each has its
 * own Radix Dialog.Root and neither's open/close state leaks into the
 * other's.
 */
export function TimelineDetailDialog({
  entry,
  onOpenChange,
}: {
  entry: TimelineEntryDto | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: founder } = useFounder(entry?.founderId ?? undefined);
  const [traceOpen, setTraceOpen] = useState(false);
  /**
   * FR-35. Holds the entry being repeated rather than a boolean, so the
   * repeat dialog keeps the entry it was opened for even as this dialog
   * closes underneath it — and so `RepeatEntryDialog`, which reads two
   * registers, is not mounted at all until somebody asks for it.
   */
  const [repeating, setRepeating] = useState<TimelineEntryDto | null>(null);
  // Timeline is a Simple-mode surface, so this link cannot say "journal
  // entry" (Tier 1, V-01). Written as two whole labels rather than by
  // substituting a term into one sentence: "View full what we recorded" is
  // the awkward paraphrase §13.3 explicitly warns against. Same destination,
  // same data — only the wording differs (M-02, M-03).
  const { isSimple } = useMode();

  return (
    <>
      <Dialog open={entry !== null} onOpenChange={onOpenChange}>
        <DialogContent>
          {entry && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <DialogTitle className="font-mono text-base">{entry.referenceNumber}</DialogTitle>
                  <EntryTypeBadge type={entry.entryType} />
                </div>
                <DialogDescription>{formatDateTime(entry.date)}</DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-2 text-sm">
                <p className="text-foreground">{entry.description}</p>

                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Amount</span>
                  <span className="font-medium tabular-nums">
                    {entry.amount === null ? '—' : formatSignedMoney(entry.amount)}
                  </span>
                </div>

                {founder && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Founder</span>
                    <span>{founder.name}</span>
                  </div>
                )}

                {entry.reversalOfEntryId && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Reverses</span>
                    <Link
                      to={`/journal/${entry.reversalOfEntryId}`}
                      onClick={() => onOpenChange(false)}
                      className="rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      View original entry
                    </Link>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
                {/* FR-35 — "Do this again", not "Repeat". The label has to
                    promise a form rather than an outcome: a founder who
                    reads "Repeat" and gets a permanent entry has been
                    misled, and a permanent entry is what a recorded one is
                    (AC-063). This closes the detail view and opens the
                    filled-in form; nothing is recorded until they submit
                    it. */}
                {canOfferRepeat(entry) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setRepeating(entry);
                      onOpenChange(false);
                    }}
                  >
                    <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Do this again
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => setTraceOpen(true)}>
                  <ShieldCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Trace
                </Button>
                <Button asChild>
                  <Link to={`/journal/${entry.id}`} onClick={() => onOpenChange(false)}>
                    {isSimple ? 'See what we recorded' : 'View full journal entry'}
                  </Link>
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <TraceDialog
        entityType="journal-entry"
        entityId={traceOpen ? (entry?.id ?? null) : null}
        onOpenChange={setTraceOpen}
      />

      {/* A sibling, and mounted only while it is in use — the same
          reasoning TraceDialog is kept separate for (each keeps its own
          Radix root), plus the fact that this one fetches. Keying on the
          entry id makes a second repeat start from that entry's own values
          rather than from the previous one's. */}
      {repeating && (
        <RepeatEntryDialog
          key={repeating.id}
          entry={repeating}
          onOpenChange={(open) => !open && setRepeating(null)}
        />
      )}
    </>
  );
}
