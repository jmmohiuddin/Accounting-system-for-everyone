import type { IsoDateString, MoneyString } from '../common.js';
import type { JournalEntryType } from '../enums.js';

/**
 * The plain-language confirmation an entry gets AFTER it is posted (FR-32,
 * FR-33, FR-182). Every string in here is written for someone who has
 * never taken an accounting class: it names the money location, the
 * amount, the category and the resulting balance, and it never says
 * "debit", "credit", "journal" or an account code (GAC-06).
 *
 * The whole shape is generated from the STORED entry, never from the form
 * the founder filled in (PRD §23.1, TR-TXN-03) — so a confirmation can
 * never describe something other than what actually landed in the books.
 */

/**
 * One finished sentence, with its figure kept separate.
 *
 * `text` carries at most ONE `{amount}` placeholder, and `amount` is the
 * figure that belongs in it. The API does not format currency and the
 * client does not compute one: the server decides the words and the
 * number, the client only decides how ৳ and the thousands separators
 * look (implementation rule A6, PRD rule 3). A sentence with no figure at
 * all — the "this isn't new income" note, for instance — has no
 * placeholder and a null `amount`.
 */
export interface ExplainedSentenceDto {
  text: string;
  amount: MoneyString | null;
}

/** Which way a single posted line pushed the thing it names. */
export type EntryEffectDirection = 'UP' | 'DOWN';

/**
 * One posted line, described as a sentence (FR-33 "explain this").
 * `accountName` is the account's OWN name as the business named it —
 * never its code (R-11), and never a column header.
 */
export interface EntryLineExplanationDto {
  lineId: string;
  accountId: string;
  accountName: string;
  /** Set when this line moved actual money, so the client can link to the
   * money location it moved. */
  moneyAccountId: string | null;
  direction: EntryEffectDirection;
  amount: MoneyString;
  sentence: ExplainedSentenceDto;
}

/**
 * MONEY_LOCATION is a real place money sits (a bank account, a wallet,
 * the cash box). LEDGER_POSITION is everything else the entry moved —
 * what customers owe, what the business owes, what has been spent on a
 * category so far.
 */
export type EntryBalanceScope = 'MONEY_LOCATION' | 'LEDGER_POSITION';

/**
 * Where something stands NOW, after the entry (PRD §16.2's "and the
 * resulting balance"). Always read from the Balance Engine, never
 * arithmetic done on the entry itself.
 */
export interface EntryBalanceExplanationDto {
  scope: EntryBalanceScope;
  moneyAccountId: string | null;
  accountId: string | null;
  name: string;
  balance: MoneyString;
  sentence: ExplainedSentenceDto;
}

export type EntryPartyKind = 'CLIENT' | 'VENDOR' | 'OWNER';

/** The other side of the action, when it had a human one. */
export interface EntryPartyDto {
  kind: EntryPartyKind;
  id: string;
  name: string;
}

export interface EntryExplanationDto {
  entryId: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  date: IsoDateString;
  /** What changed, in one sentence: "You paid {amount} from Bank." */
  headline: ExplainedSentenceDto;
  /** The money location the action ran through, when exactly one did. */
  moneyLocationName: string | null;
  /** What the money was for, in the business's own words. Null when the
   * action had no category (a transfer, a receipt against an invoice). */
  categoryName: string | null;
  party: EntryPartyDto | null;
  /**
   * Sentences that must be read even before anyone asks for detail — the
   * "you already counted this sale" note on a receipt (FR-73), the "this
   * is not income and not an expense" note on a transfer (FR-21).
   */
  notes: string[];
  balances: EntryBalanceExplanationDto[];
  /** One sentence per posted line, revealed by "explain this". */
  lines: EntryLineExplanationDto[];
}
