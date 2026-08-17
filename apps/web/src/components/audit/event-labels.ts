import type { Mode } from '@/mode';

/**
 * What each recorded action is CALLED on screen, in both modes.
 *
 * ── Why this file exists ───────────────────────────────────────────────
 *
 * The Trace dialog used to render `EVENT_LABELS[type] ?? type`, with
 * fourteen entries against the backend's sixty-one event types. Around
 * forty-seven fell through the fallback and printed the internal key —
 * `journal.reversed`, `close.periodLocked`, `officeExpense.created` —
 * straight to the reader.
 *
 * That is two failures at once, and the second is the worse one:
 *
 *   - It is meaningless. A dotted identifier is a name the software calls
 *     something internally. Nobody outside this repository can read it.
 *   - It is a V-01 breach. Trace is reachable in Simple mode (Timeline →
 *     an entry → Trace), and `journal.posted` renders BOTH banned words at
 *     once. §13.3's own claim is that these violations are almost always
 *     in the copy written last and reviewed least; a fallback branch is
 *     exactly that.
 *
 * So the map is complete and the fallback never prints an identifier. A
 * fallback that says less is strictly better than one that leaks: the
 * reader loses a detail either way, and only one of the two also teaches
 * them a word the interface exists to keep from them.
 *
 * ── Why the labels are mode-aware ──────────────────────────────────────
 *
 * `journal.posted` is genuinely "Entry posted" to a bookkeeper, and
 * "posted" is Tier 1. The same event has to be sayable in both
 * vocabularies or one of the two modes gets a worse name for it. `simple`
 * is supplied only where it is actually needed — where the accounting
 * label carries a Tier 1 term, or where `mode/navigation.ts` has already
 * established a different Simple word for the same thing (Assets →
 * Equipment, Reconciliation → Bank matching, money locations → where you
 * keep money). Inventing a second phrasing everywhere else would put two
 * names on one concept for no reader's benefit.
 *
 * The safety net is a test, not a type: `event-labels.test.ts` enumerates
 * the catalog and asserts every Simple-mode string is clean under the same
 * guard that polices the rendered DOM. A label added later without its
 * plain twin fails there rather than on a user's screen.
 */

export interface EventLabel {
  /** What a bookkeeper calls it. */
  accounting: string;
  /** The same fact in the owner's words. Omitted where the accounting
   * label already survives the Simple-mode vocabulary rule unchanged. */
  simple?: string;
}

/**
 * What is rendered for an event type this build has no label for.
 *
 * It says less than the key would, and that is the point — see the note
 * above. It should never be reached: the completeness test asserts every
 * type in the backend catalog is mapped, and it exists for the window
 * between a new event landing in the API and its label landing here.
 */
export const UNLABELLED_EVENT = 'A recorded change';

/**
 * Every event type in `apps/api/src/events/catalog.ts`, in that file's
 * order so the two can be read side by side.
 *
 * Deliberately NOT typed as `Record<EventType, …>`: `@nfos/shared`'s
 * `EventType` covers only sixteen of the sixty-one — it claims to mirror
 * the catalog and does not — so keying off it would have hidden the
 * majority of the gap behind a type that looked authoritative. The test
 * reads the catalog itself instead.
 */
export const EVENT_LABELS: Readonly<Record<string, EventLabel>> = {
  // ── The ledger ───────────────────────────────────────────────────────
  'journal.posted': { accounting: 'Entry posted', simple: 'Recorded' },
  'journal.reversed': { accounting: 'Entry reversed', simple: 'Undone by a correction' },
  'reference-number.assigned': { accounting: 'Reference number assigned' },
  'equity.changed': { accounting: "Owner's equity changed", simple: "An owner's share changed" },

  // ── Where money is kept ──────────────────────────────────────────────
  'money-account.created': {
    accounting: 'Money location added',
    simple: 'A place you keep money was added',
  },
  'money-account.archived': {
    accounting: 'Money location archived',
    simple: 'A place you keep money was archived',
  },
  'money-account.renamed': {
    accounting: 'Money location renamed',
    simple: 'A place you keep money was renamed',
  },

  // ── Sign-in ──────────────────────────────────────────────────────────
  'founder.updated': { accounting: 'Owner settings changed' },
  'auth.login.succeeded': { accounting: 'Signed in' },
  'auth.login.failed': { accounting: 'Sign-in attempt failed' },
  'auth.logout': { accounting: 'Signed out' },

  // ── Views that refresh rather than record ────────────────────────────
  'dashboard.changed': { accounting: 'Dashboard figures changed' },
  'timeline.changed': { accounting: 'Timeline changed' },
  'report.generated': { accounting: 'Report produced' },

  // ── Import (FR-200) ──────────────────────────────────────────────────
  // ONE event for a whole imported file, carrying its row count and the
  // checksum of the bytes (§33). The label names the FILE rather than the
  // rows, because bringing a file in is what the founder did — four hundred
  // rows of audit trail would bury it.
  'import.committed': { accounting: 'File imported', simple: 'Records brought in' },

  // ── Tags ─────────────────────────────────────────────────────────────
  'tag.created': { accounting: 'Tag created' },
  'tag.renamed': { accounting: 'Tag renamed' },
  'tag.archived': { accounting: 'Tag archived' },
  'tag.attached': { accounting: 'Tag attached' },
  'tag.detached': { accounting: 'Tag removed' },

  // ── Bank matching ────────────────────────────────────────────────────
  'reconciliation.imported': {
    accounting: 'Bank statement imported',
    simple: 'Bank statement brought in for matching',
  },
  'reconciliation.matchResolved': {
    accounting: 'Reconciliation match resolved',
    simple: 'A bank line was matched up',
  },
  'reconciliation.completed': {
    accounting: 'Reconciliation completed',
    simple: 'Bank matching finished',
  },
  'reconciliation.reopened': {
    accounting: 'Reconciliation reopened',
    simple: 'Bank matching reopened',
  },

  // ── Clients and what they owe ────────────────────────────────────────
  'client.created': { accounting: 'Client added' },
  'client.updated': { accounting: 'Client details changed' },
  'client.archived': { accounting: 'Client archived' },
  'invoice.created': { accounting: 'Invoice raised' },
  'invoice.archived': { accounting: 'Invoice archived' },
  'client.receiptRecorded': { accounting: 'Payment received from a client' },

  // ── Vendors and what is owed to them ─────────────────────────────────
  'vendor.created': { accounting: 'Vendor added' },
  'vendor.updated': { accounting: 'Vendor details changed' },
  'vendor.archived': { accounting: 'Vendor archived' },
  'bill.created': { accounting: 'Bill recorded' },
  'bill.archived': { accounting: 'Bill archived' },
  'vendor.paymentRecorded': { accounting: 'Payment made to a vendor' },

  // ── The asset register. §13.2 names it for the thing on the shelf. ───
  'asset.created': { accounting: 'Asset added', simple: 'Equipment added' },
  'asset.updated': { accounting: 'Asset details changed', simple: 'Equipment details changed' },
  'asset.archived': { accounting: 'Asset archived', simple: 'Equipment archived' },
  'asset.disposed': { accounting: 'Asset disposed of', simple: 'Equipment disposed of' },

  // ── Subscriptions, deals, spending ───────────────────────────────────
  'subscription.created': { accounting: 'Subscription added' },
  'subscription.updated': { accounting: 'Subscription changed' },
  'subscription.archived': { accounting: 'Subscription archived' },
  'subscription.renewalRecorded': { accounting: 'Subscription renewal recorded' },
  'deal.created': { accounting: 'Deal created' },
  'deal.updated': { accounting: 'Deal changed' },
  'deal.completed': { accounting: 'Deal completed' },
  'deal.archived': { accounting: 'Deal archived' },
  'officeExpense.created': { accounting: 'Office expense recorded' },
  'moneyDeposit.created': { accounting: 'Money added to a business account' },
  'budget.created': { accounting: 'Budget set' },
  'budget.updated': { accounting: 'Budget changed' },
  'budget.archived': { accounting: 'Budget archived' },

  // ── Documents ────────────────────────────────────────────────────────
  'document.uploaded': { accounting: 'Document uploaded' },
  'document.archived': { accounting: 'Document archived' },

  // ── Period close ─────────────────────────────────────────────────────
  'close.started': { accounting: 'Period close started', simple: 'Period wrap-up started' },
  'close.entriesPosted': {
    accounting: 'Closing entries posted',
    simple: 'Period wrap-up figures recorded',
  },
  'close.periodLocked': { accounting: 'Period locked' },
  'close.periodReopened': { accounting: 'Period reopened' },

  // ── Alerts ───────────────────────────────────────────────────────────
  'alert.raised': { accounting: 'Alert raised' },
  'alert.acknowledged': { accounting: 'Alert acknowledged' },
  'alert.resolved': { accounting: 'Alert resolved' },
};

/**
 * What to show a reader in `mode` for `eventType`.
 *
 * Never returns the raw type. An unmapped event is a gap in this file, and
 * the reader is the wrong person to show it to.
 */
export function eventLabel(eventType: string, mode: Mode): string {
  const label = EVENT_LABELS[eventType];
  if (!label) return UNLABELLED_EVENT;
  return mode === 'SIMPLE' ? (label.simple ?? label.accounting) : label.accounting;
}

/** The string a Simple-mode reader would see — the one the V-01 guard has
 * to clear. Exported so the completeness test can check every entry
 * without rendering sixty-one dialogs. */
export function simpleLabelOf(label: EventLabel): string {
  return label.simple ?? label.accounting;
}
