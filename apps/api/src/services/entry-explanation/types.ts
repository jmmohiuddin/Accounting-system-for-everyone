import type { JournalEntryType, Prisma } from '@prisma/client';

/**
 * Declared here rather than imported from `@nfos/shared`: the service
 * layer owns its own vocabulary and the wire contract mirrors it, never
 * the other way round — the same direction every other service in this
 * codebase points (api-contracts maps domain → DTO; no domain type
 * imports a DTO). The unions are identical by intent, and the mapper in
 * `api-contracts/entry-explanation.ts` is where that is checked.
 */

/** Which way a single posted line pushed the thing it names. */
export type EntryEffectDirection = 'UP' | 'DOWN';

/** MONEY_LOCATION is a real place money sits; LEDGER_POSITION is
 * everything else the entry moved. */
export type EntryBalanceScope = 'MONEY_LOCATION' | 'LEDGER_POSITION';

export type EntryPartyKind = 'CLIENT' | 'VENDOR' | 'OWNER';

/**
 * One finished sentence and its figure, kept apart.
 *
 * `text` holds at most one `{amount}` token; `amount` is what belongs
 * there. The server decides both the words and the number — the client
 * only decides how ৳ and the separators look (implementation rule A6:
 * the client computes nothing financial). Splitting them is what lets
 * that be true without the API growing a second currency formatter
 * alongside the web's `formatMoney`.
 */
export interface ExplainedSentence {
  text: string;
  amount: Prisma.Decimal | null;
}

export interface EntryLineExplanation {
  lineId: string;
  accountId: string;
  accountName: string;
  moneyAccountId: string | null;
  direction: EntryEffectDirection;
  amount: Prisma.Decimal;
  sentence: ExplainedSentence;
}

export interface EntryBalanceExplanation {
  scope: EntryBalanceScope;
  moneyAccountId: string | null;
  accountId: string | null;
  name: string;
  balance: Prisma.Decimal;
  sentence: ExplainedSentence;
}

export interface EntryParty {
  kind: EntryPartyKind;
  id: string;
  name: string;
}

export interface EntryExplanation {
  entryId: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  date: Date;
  headline: ExplainedSentence;
  moneyLocationName: string | null;
  categoryName: string | null;
  party: EntryParty | null;
  notes: string[];
  balances: EntryBalanceExplanation[];
  lines: EntryLineExplanation[];
}

/**
 * Turns a POSTED entry into words a founder who has never seen a ledger
 * can read (FR-32, FR-33, FR-182 — the confirmation half of Simple Mode,
 * recorded as audit finding AUD-32 and called by the PRD "the single
 * largest UX gap").
 *
 * The input is an entry ID and nothing else. That is the whole design
 * (PRD §23.1, TR-TXN-03): the explanation is generated from what the
 * ledger actually stored, never from the form the founder submitted, so
 * there is no arrangement of bugs in which the confirmation describes
 * something other than what happened. A service that accepted the form
 * input as a shortcut would be able to lie; this one cannot.
 *
 * Nothing here is Simple-Mode-only data (PRD rule 5) — Accounting Mode
 * reads the same response and simply chooses to render the accountant's
 * view of the same entry instead.
 */
export interface EntryExplanationService {
  /** Throws `NotFoundError` when no entry carries that id. */
  explain(entryId: string): Promise<EntryExplanation>;
}
