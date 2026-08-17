import type {
  Account,
  JournalEntry,
  JournalLine,
  MoneyAccount,
  MoneyDepositReason,
} from '@prisma/client';

/**
 * One posted line, already joined to the two things a sentence about it
 * needs to name: the account it hit, and — when it moved real money — the
 * Money Location that money sits in (Architecture §2.2).
 *
 * The join happens here rather than in the service because the service is
 * a pure writer of sentences: give it names and figures, it gives back
 * English. Nothing in the service layer knows what a Prisma include is.
 */
export interface JournalLineWithNames {
  line: JournalLine;
  account: Account;
  moneyAccount: MoneyAccount | null;
}

/**
 * WHICH ACTION produced this entry, resolved through the unique
 * `journal_entry_id` back-reference each register already carries (see
 * schema.prisma's JournalEntry back-relation block). This is how the
 * confirmation knows to say "Acme Ltd paid you" instead of "you received
 * money", and how it knows a receipt is a receipt — the one case FR-73
 * requires a specific sentence for.
 *
 * Deliberately NOT read from `JournalEntry.sourceType/sourceId`: those two
 * columns exist in the schema but nothing in the system writes them yet, so
 * trusting them would make the confirmation silently generic for every
 * entry. The FK back-references are real, enforced, and already populated
 * by every register that posts.
 */
export type EntryOrigin =
  | { kind: 'RECEIPT'; clientId: string; clientName: string; invoiceNumber: string }
  | { kind: 'INVOICE_ISSUE'; clientId: string; clientName: string; invoiceNumber: string }
  | { kind: 'PAYMENT'; vendorId: string; vendorName: string; billNumber: string }
  | { kind: 'BILL_RECORD'; vendorId: string; vendorName: string; billNumber: string }
  | { kind: 'OFFICE_EXPENSE'; category: string; description: string | null }
  | {
      kind: 'MONEY_DEPOSIT';
      reason: MoneyDepositReason;
      founderId: string | null;
      founderName: string | null;
    };

/** Everything the Entry Explanation Service needs about ONE posted entry,
 * gathered in a single round trip. */
export interface EntryContext {
  entry: JournalEntry;
  lines: JournalLineWithNames[];
  /** Null when the entry came from the generic posting forms rather than a
   * register — an ordinary case, not a failure. */
  origin: EntryOrigin | null;
}

/**
 * Read-only. Exists solely to serve the plain-language confirmation layer
 * (FR-32, FR-33, FR-182); it never writes, and it is not a second way to
 * read the journal — Journal Query Service remains the entry reader for
 * every accountant-facing screen. What this adds is the JOIN to names and
 * to the originating register, which no existing repository exposes.
 */
export interface EntryContextRepository {
  findByEntryId(entryId: string): Promise<EntryContext | null>;
}
