import type { IsoDateString, MoneyString } from '../common.js';
import type { AccountType, JournalEntryType } from '../enums.js';

// ─────────────────────────────────────────────────────────────────────────
// The ledger (FR-50…FR-53)
//
// The layer of the books that sits BETWEEN a statement figure and the
// entry behind it, and the one this product did not have: a report line
// could be clicked, and what it led to was a filtered entry list with no
// opening balance, no running balance and no statement of what the other
// side of each entry was.
//
// Three rules shape every field below.
//
//   A6  — the client computes nothing financial. Every figure here,
//         including each line's RUNNING BALANCE and the T-account's
//         balancing figure, is derived server-side from the journal. A
//         running total accumulated in the browser is the exact drift this
//         rule exists to prevent: it would be right on a full page and
//         silently wrong on a filtered, sorted or paginated one.
//   R-06 — opening + movements = closing, asserted rather than implied.
//         `LedgerReconciliationDto` carries the assertion and its verdict
//         in words, the same way every statement tie-out does (§16.6).
//   §31  — money crosses the boundary as a fixed 2-decimal string.
// ─────────────────────────────────────────────────────────────────────────

export type LedgerKindDto = 'ACCOUNT_LEDGER' | 'GENERAL_LEDGER';

export type NormalBalanceDto = 'DEBIT' | 'CREDIT';

/**
 * The same three claims every statement header makes (TR-RPT-03 / INV-18):
 * what this is, on what basis, and when it was produced.
 *
 * Deliberately its own type rather than a widened `StatementHeaderDto`. A
 * ledger is not one of the four primary statements, `StatementKindDto`
 * enumerates exactly those four, and a ledger has no comparative period
 * and no "as at" variant — it is always a period, because a ledger with no
 * start date has no opening balance to reconcile against.
 */
export interface LedgerHeaderDto {
  statement: LedgerKindDto;
  title: string;
  basis: 'ACCRUAL' | 'CASH';
  basisNote: string;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  generatedAt: IsoDateString;
}

/** The other side of one entry — what this posting was against. */
export interface LedgerCounterAccountDto {
  accountId: string;
  accountCode: string;
  accountName: string;
}

/**
 * One posting to one account, as a ledger presents it.
 *
 * ── Counter-accounts, and why this is a LIST ───────────────────────────
 *
 * A two-line entry has exactly one counter-account and every ledger in
 * every textbook prints it. A compound entry has several — a purchase that
 * debits an expense and a tax account and credits one bank line has two
 * counter-accounts from the bank's side — and the tempting shortcut is to
 * print the first one. That shortcut states a fact that is not true: it
 * tells the reader this payment was for one thing when it was for two, and
 * nothing on the row admits it.
 *
 * So the field is a list, `isSplit` says outright when there is more than
 * one, and `counterAccountSummary` is the one-cell wording for a narrow
 * column — "Cash at Bank", or "Split — 3 accounts". The full list is still
 * on the row for a UI with room to show it.
 *
 * Counter-accounts are the lines of the same entry on the OPPOSITE side
 * from this one, de-duplicated. An entry that touches the same account
 * twice contributes it once.
 */
export interface LedgerLineDto {
  lineId: string;
  entryId: string;
  referenceNumber: string;
  entryDate: IsoDateString;
  entryType: JournalEntryType;
  /** The entry's own stated reason, where it has one. */
  reason: string | null;
  /** FR-46 — what this entry was recorded from, so the drill path can run
   * report → ledger → entry → the business action behind it. */
  sourceType: string | null;
  sourceId: string | null;
  isAdjusting: boolean;
  isClosing: boolean;
  debit: MoneyString;
  credit: MoneyString;
  /**
   * This line's effect on the balance, signed in the account's OWN
   * normal-balance direction — positive when it moves the account further
   * into the side its type normally occupies. `runningBalance` is the sum
   * of the opening balance and every `movement` up to and including this
   * line, in that same direction.
   */
  movement: MoneyString;
  runningBalance: MoneyString;
  counterAccounts: LedgerCounterAccountDto[];
  isSplit: boolean;
  counterAccountSummary: string;
}

/**
 * R-06 in the response, not merely in a test.
 *
 * The closing balance is derived TWICE by different routes — once by
 * rolling the opening balance forward through the lines, and once by
 * asking Balance Engine for the account's balance at the period end — and
 * this states whether the two agree. They can only disagree if a line was
 * excluded from the ledger that Balance Engine counted, which is precisely
 * the failure a ledger must never present silently.
 */
export interface LedgerReconciliationDto {
  openingBalance: MoneyString;
  totalDebits: MoneyString;
  totalCredits: MoneyString;
  /** Net movement over the period, in the account's normal-balance direction. */
  netMovement: MoneyString;
  /** Opening + net movement — the ledger's own answer. */
  closingBalance: MoneyString;
  /** Balance Engine's answer, derived without reference to these lines. */
  independentClosingBalance: MoneyString;
  difference: MoneyString;
  reconciles: boolean;
  verdict: string;
}

/** One row of one side of a T-account. */
export interface TAccountSideLineDto {
  /** "Balance b/d", a counter-account's name, or "Balance c/d". */
  label: string;
  amount: MoneyString;
  /** Null on the brought-down and carried-down rows, which are figures
   * rather than postings and have no entry to drill into. */
  entryId: string | null;
  entryDate: IsoDateString | null;
  referenceNumber: string | null;
}

/**
 * FR-51 — the classic two-column form: debits left, credits right, the
 * brought-down opening balance on the side its type belongs on, and the
 * BALANCING figure on whichever side is short, so the two columns total to
 * the same number.
 *
 * Every figure is computed server-side, including which side balances. The
 * balancing side is the whole point of drawing a T-account — it is how a
 * reader sees, rather than is told, which way an account sits — and
 * deciding it in the browser would mean two implementations of the same
 * accounting judgement.
 */
export interface TAccountDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalanceDto;
  debits: TAccountSideLineDto[];
  credits: TAccountSideLineDto[];
  /** Both totals INCLUDE the balancing figure, so they are equal — that
   * equality is what a ruled-off T-account asserts. */
  debitTotal: MoneyString;
  creditTotal: MoneyString;
  /** The side the carried-down figure was written on, or null when the two
   * columns already agreed and the account closes at zero. */
  balancingSide: NormalBalanceDto | null;
  balancingAmount: MoneyString;
  /** Which side the closing balance sits on — the opposite of
   * `balancingSide`, and null for a zero balance. Stated separately
   * because "the balance is carried down on the credit side" and "this is
   * a debit balance" are the same fact said two ways, and a reader should
   * not have to invert one to get the other. */
  closingSide: NormalBalanceDto | null;
  closingAmount: MoneyString;
  /** The sentence the form asserts about itself, e.g. "Closes with a debit
   * balance of 4,500.00, which is the normal side for an expense account." */
  verdict: string;
}

/** FR-50 — one account's ledger for one period. */
export interface AccountLedgerDto {
  header: LedgerHeaderDto;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalanceDto;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  openingBalance: MoneyString;
  lines: LedgerLineDto[];
  totalDebits: MoneyString;
  totalCredits: MoneyString;
  netMovement: MoneyString;
  closingBalance: MoneyString;
  reconciliation: LedgerReconciliationDto;
  tAccount: TAccountDto;
}

/** One account's slice of the cross-account General Ledger (FR-52). */
export interface GeneralLedgerAccountDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalanceDto;
  openingBalance: MoneyString;
  lines: LedgerLineDto[];
  totalDebits: MoneyString;
  totalCredits: MoneyString;
  netMovement: MoneyString;
  closingBalance: MoneyString;
  /** R-06 per account — see `LedgerReconciliationDto`. */
  reconciles: boolean;
}

/**
 * FR-52 — every account's ledger for one period, in one response.
 *
 * `totalDebits` and `totalCredits` are the period's postings summed across
 * every account included, and they must be equal: each entry balances by
 * itself (BR-01), so any set of whole entries balances. `crossFootAgrees`
 * says whether they do, in words — a General Ledger that did not
 * cross-foot would mean a line was dropped somewhere between the journal
 * and this report.
 */
export interface GeneralLedgerDto {
  header: LedgerHeaderDto;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  accounts: GeneralLedgerAccountDto[];
  totalDebits: MoneyString;
  totalCredits: MoneyString;
  crossFootDifference: MoneyString;
  crossFootAgrees: boolean;
  crossFootVerdict: string;
  /** How many of the accounts listed had at least one posting in the
   * period; the rest are carrying an opening balance forward untouched. */
  accountsWithActivity: number;
  allAccountsReconcile: boolean;
}
