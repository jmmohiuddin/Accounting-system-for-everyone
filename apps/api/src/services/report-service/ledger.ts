import { Prisma, type Account, type AccountType } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { reportRepository } from '../../repositories/report-repository/report.repository.js';
import type { LedgerLine as LedgerSourceLine } from '../../repositories/report-repository/types.js';
import type { ReportRepository } from '../../repositories/report-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import {
  ACCRUAL_BASIS,
  ACCRUAL_BASIS_NOTE,
  ZERO,
  instantBefore,
  isDebitNormal,
} from './statement-support.js';
import type { ReportBasis } from './types.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  The Ledger (FR-50…FR-53).
 * ══════════════════════════════════════════════════════════════════════
 *
 * The books had a journal and they had statements, and nothing in between.
 * A figure on the Balance Sheet linked to an account page showing two stat
 * cards lifted out of the trial balance; the drill path stopped there. A
 * ledger is what closes that gap — the account's own history, in date
 * order, with a running balance and the other side of every entry named.
 *
 * ── Why this is its own module and not a method on ReportService ───────
 *
 * The four primary statements share a great deal of scaffolding
 * (`StatementFigure`, comparatives, tie-outs) because they are variations
 * on one idea: classify every account's position at a moment. A ledger is
 * the opposite shape — one account, every posting, in sequence — and it
 * needs none of that scaffolding. It reuses what genuinely IS shared: the
 * normal-balance convention (`isDebitNormal`), the basis note, and Balance
 * Engine for every balance.
 *
 * ── The rules this file is built to keep ───────────────────────────────
 *
 * **A2 / §31.** Nothing here is stored. Opening and closing balances come
 * from Balance Engine, the single production source for a balance; the
 * lines come from the journal. There is no ledger table and there must
 * never be one — a ledger is a VIEW of the journal, and a materialised one
 * would be a second financial truth able to drift from the first.
 *
 * **A6.** Every figure a client renders is computed here, including the
 * running balance. The alternative — ship the lines and accumulate in the
 * browser — is right exactly once, on an unfiltered, unsorted, unpaginated
 * page, and silently wrong the moment any of those three changes.
 *
 * **R-06.** Opening + movements = closing is ASSERTED, not assumed. The
 * closing balance is derived twice by different routes and the two are
 * compared, because the failure mode worth catching is a line the ledger
 * left out that the balance counted, and that failure is invisible unless
 * something checks for it.
 *
 * **R-11.** No account code appears anywhere in this file. Every account
 * is either supplied by the caller or read from the chart.
 */

// ─────────────────────────────────────────────────────────────────────────
// Domain types. Money is `Prisma.Decimal` throughout — the DTO mapper is
// the only place it becomes a string.
// ─────────────────────────────────────────────────────────────────────────

export type LedgerKind = 'ACCOUNT_LEDGER' | 'GENERAL_LEDGER';
export type NormalBalance = 'DEBIT' | 'CREDIT';

export interface LedgerHeader {
  statement: LedgerKind;
  title: string;
  basis: ReportBasis;
  basisNote: string;
  periodStart: Date;
  periodEnd: Date;
  generatedAt: Date;
}

export interface LedgerCounterAccount {
  accountId: string;
  accountCode: string;
  accountName: string;
}

export interface LedgerEntryLine {
  lineId: string;
  entryId: string;
  referenceNumber: string;
  entryDate: Date;
  entryType: LedgerSourceLine['journalEntry']['entryType'];
  reason: string | null;
  sourceType: string | null;
  sourceId: string | null;
  isAdjusting: boolean;
  isClosing: boolean;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  movement: Prisma.Decimal;
  runningBalance: Prisma.Decimal;
  counterAccounts: LedgerCounterAccount[];
  isSplit: boolean;
  counterAccountSummary: string;
}

export interface LedgerReconciliation {
  openingBalance: Prisma.Decimal;
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  netMovement: Prisma.Decimal;
  closingBalance: Prisma.Decimal;
  independentClosingBalance: Prisma.Decimal;
  difference: Prisma.Decimal;
  reconciles: boolean;
  verdict: string;
}

export interface TAccountSideLine {
  label: string;
  amount: Prisma.Decimal;
  entryId: string | null;
  entryDate: Date | null;
  referenceNumber: string | null;
}

export interface TAccount {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  debits: TAccountSideLine[];
  credits: TAccountSideLine[];
  debitTotal: Prisma.Decimal;
  creditTotal: Prisma.Decimal;
  balancingSide: NormalBalance | null;
  balancingAmount: Prisma.Decimal;
  closingSide: NormalBalance | null;
  closingAmount: Prisma.Decimal;
  verdict: string;
}

export interface AccountLedgerReport {
  header: LedgerHeader;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  periodStart: Date;
  periodEnd: Date;
  openingBalance: Prisma.Decimal;
  lines: LedgerEntryLine[];
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  netMovement: Prisma.Decimal;
  closingBalance: Prisma.Decimal;
  reconciliation: LedgerReconciliation;
  tAccount: TAccount;
}

export interface GeneralLedgerAccount {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  openingBalance: Prisma.Decimal;
  lines: LedgerEntryLine[];
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  netMovement: Prisma.Decimal;
  closingBalance: Prisma.Decimal;
  reconciles: boolean;
}

export interface GeneralLedgerReport {
  header: LedgerHeader;
  periodStart: Date;
  periodEnd: Date;
  accounts: GeneralLedgerAccount[];
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  crossFootDifference: Prisma.Decimal;
  crossFootAgrees: boolean;
  crossFootVerdict: string;
  accountsWithActivity: number;
  allAccountsReconcile: boolean;
}

export interface LedgerPeriodInput {
  startDate: Date;
  endDate: Date;
}

export interface AccountLedgerInput extends LedgerPeriodInput {
  accountId: string;
}

export interface GeneralLedgerInput extends LedgerPeriodInput {
  /** Narrow the report to specific accounts. Omitted means the whole
   * chart, which is what "General Ledger" means. */
  accountIds?: string[];
  type?: AccountType;
  /** Include accounts that neither carry an opening balance nor were
   * posted to in the period. Off by default: a General Ledger padded with
   * dozens of empty accounts hides the ones that moved. */
  includeEmptyAccounts?: boolean;
}

export interface LedgerService {
  getAccountLedger(input: AccountLedgerInput): Promise<AccountLedgerReport>;
  getGeneralLedger(input: GeneralLedgerInput): Promise<GeneralLedgerReport>;
}

export interface LedgerDeps {
  accounts: AccountRepository;
  balances: BalanceEngine;
  reports: ReportRepository;
}

// ─────────────────────────────────────────────────────────────────────────
// Building blocks
// ─────────────────────────────────────────────────────────────────────────

function normalBalanceOf(type: AccountType): NormalBalance {
  return isDebitNormal(type) ? 'DEBIT' : 'CREDIT';
}

function makeLedgerHeader(input: {
  statement: LedgerKind;
  title: string;
  period: LedgerPeriodInput;
  generatedAt: Date;
}): LedgerHeader {
  return {
    statement: input.statement,
    title: input.title,
    basis: ACCRUAL_BASIS,
    basisNote: ACCRUAL_BASIS_NOTE,
    periodStart: input.period.startDate,
    periodEnd: input.period.endDate,
    generatedAt: input.generatedAt,
  };
}

/**
 * Which side a posting sits on.
 *
 * A journal line carries both columns and exactly one of them is positive
 * — every writer in the system posts it that way and Trigger 1 balances
 * the entry as a whole. A line with neither column positive is a zero
 * posting: it belongs to neither side, so it contributes no
 * counter-account and is not a counter-account of anything.
 */
function sideOf(line: { debit: Prisma.Decimal; credit: Prisma.Decimal }): NormalBalance | null {
  if (line.debit.greaterThan(ZERO)) return 'DEBIT';
  if (line.credit.greaterThan(ZERO)) return 'CREDIT';
  return null;
}

/**
 * The other side of this entry.
 *
 * The counter-accounts of a line are the accounts on the OPPOSITE side of
 * the same entry, de-duplicated: an entry that credits one account twice
 * names it once. Order follows the entry's own line order, which is the
 * order the person recording it chose.
 *
 * A compound entry has more than one, and this returns all of them. The
 * shortcut — take the first — prints a fact that is not true: it tells the
 * reader a payment was for one thing when it was for three, with nothing
 * on the row admitting it. `isSplit` and the summary wording exist so a
 * one-line column can say "Split — 3 accounts" instead of picking.
 */
function counterAccountsFor(line: LedgerSourceLine): LedgerCounterAccount[] {
  const side = sideOf(line);
  if (side === null) return [];
  const opposite: NormalBalance = side === 'DEBIT' ? 'CREDIT' : 'DEBIT';

  const found: LedgerCounterAccount[] = [];
  const seen = new Set<string>();
  for (const sibling of line.journalEntry.lines) {
    if (sibling.id === line.id) continue;
    if (sideOf(sibling) !== opposite) continue;
    if (seen.has(sibling.accountId)) continue;
    seen.add(sibling.accountId);
    found.push({
      accountId: sibling.accountId,
      accountCode: sibling.account.code,
      accountName: sibling.account.name,
    });
  }
  return found;
}

/**
 * The one-cell wording for the counter-account column.
 *
 * "No counter-account recorded" is not a defensive nicety. A line whose
 * entry has nothing on the opposite side cannot happen through the posting
 * gateway — Trigger 1 rejects an unbalanced entry — so if one ever appears
 * on a ledger, the ledger has to say so rather than print an empty cell a
 * reader will take for a formatting gap.
 */
function summariseCounterAccounts(counterAccounts: LedgerCounterAccount[]): string {
  if (counterAccounts.length === 0) return 'No counter-account recorded';
  if (counterAccounts.length === 1) return counterAccounts[0]!.accountName;
  return `Split — ${counterAccounts.length} accounts`;
}

/**
 * The running balance, and the only place it is computed.
 *
 * Signed in the account's OWN normal-balance direction, matching Balance
 * Engine exactly: positive means the account sits where its type expects
 * it to. That is what makes the reconciliation below meaningful — the two
 * derivations are comparable only because they use one convention.
 */
function buildLines(
  account: Account,
  sourceLines: LedgerSourceLine[],
  openingBalance: Prisma.Decimal,
): {
  lines: LedgerEntryLine[];
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  closingBalance: Prisma.Decimal;
} {
  const debitNormal = isDebitNormal(account.type);
  let running = openingBalance;
  let totalDebits = ZERO;
  let totalCredits = ZERO;
  const lines: LedgerEntryLine[] = [];

  for (const source of sourceLines) {
    const movement = debitNormal
      ? source.debit.minus(source.credit)
      : source.credit.minus(source.debit);
    running = running.plus(movement);
    totalDebits = totalDebits.plus(source.debit);
    totalCredits = totalCredits.plus(source.credit);

    const counterAccounts = counterAccountsFor(source);
    lines.push({
      lineId: source.id,
      entryId: source.journalEntryId,
      referenceNumber: source.journalEntry.referenceNumber,
      entryDate: source.journalEntry.entryDate,
      entryType: source.journalEntry.entryType,
      reason: source.journalEntry.reason,
      sourceType: source.journalEntry.sourceType,
      sourceId: source.journalEntry.sourceId,
      isAdjusting: source.journalEntry.isAdjusting,
      isClosing: source.journalEntry.isClosing,
      debit: source.debit,
      credit: source.credit,
      movement,
      runningBalance: running,
      counterAccounts,
      isSplit: counterAccounts.length > 1,
      counterAccountSummary: summariseCounterAccounts(counterAccounts),
    });
  }

  return { lines, totalDebits, totalCredits, closingBalance: running };
}

/**
 * R-06, stated in the response.
 *
 * `closingBalance` is the opening balance rolled forward through the lines
 * this ledger prints. `independentClosingBalance` is Balance Engine's own
 * answer at the same date, derived from the journal without reference to
 * those lines. Equal is the only acceptable outcome, and the verdict says
 * which it was rather than leaving a reader to compare two numbers.
 */
function reconcile(params: {
  accountName: string;
  openingBalance: Prisma.Decimal;
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  closingBalance: Prisma.Decimal;
  independentClosingBalance: Prisma.Decimal;
}): LedgerReconciliation {
  const netMovement = params.closingBalance.minus(params.openingBalance);
  const difference = params.closingBalance.minus(params.independentClosingBalance);
  const reconciles = difference.isZero();

  return {
    openingBalance: params.openingBalance,
    totalDebits: params.totalDebits,
    totalCredits: params.totalCredits,
    netMovement,
    closingBalance: params.closingBalance,
    independentClosingBalance: params.independentClosingBalance,
    difference,
    reconciles,
    verdict: reconciles
      ? `Reconciles. Opening balance of ${params.openingBalance.toFixed(2)} plus movements of ` +
        `${netMovement.toFixed(2)} gives the closing balance of ` +
        `${params.closingBalance.toFixed(2)}, which is the same figure the balance for this ` +
        'account is derived from independently.'
      : `DOES NOT reconcile. Rolling ${params.accountName}'s opening balance of ` +
        `${params.openingBalance.toFixed(2)} forward through the entries listed gives ` +
        `${params.closingBalance.toFixed(2)}, but this account's balance at the period end is ` +
        `${params.independentClosingBalance.toFixed(2)} — a difference of ` +
        `${difference.abs().toFixed(2)}. A posting exists that this ledger did not list. Do not ` +
        'rely on the running balance until the Verification Report has been run.',
  };
}

/**
 * FR-51 — the T-account.
 *
 * Debits left, credits right, the opening balance brought down on the side
 * its type belongs on, and the balancing figure written on whichever side
 * is short so that the two columns rule off to the same total. That
 * balancing figure is the whole point of the form: it is how a reader SEES
 * which way the account sits, rather than being told.
 *
 * The opening balance is entered as an amount, not as a sign. An account
 * sitting abnormally — an asset in credit — brings its opening balance
 * down on the CREDIT side, which is exactly what a hand-drawn T-account
 * would show and exactly the thing a reader needs to notice.
 */
function buildTAccount(params: {
  account: Account;
  openingBalance: Prisma.Decimal;
  lines: LedgerEntryLine[];
  closingBalance: Prisma.Decimal;
}): TAccount {
  const { account, openingBalance, lines, closingBalance } = params;
  const normalBalance = normalBalanceOf(account.type);
  const debits: TAccountSideLine[] = [];
  const credits: TAccountSideLine[] = [];

  if (!openingBalance.isZero()) {
    // Positive means "in the account's own normal direction", so a
    // positive opening on a debit-normal account is a debit; a negative
    // one is that account sitting on the other side.
    const openingSide: NormalBalance = openingBalance.isPositive()
      ? normalBalance
      : normalBalance === 'DEBIT'
        ? 'CREDIT'
        : 'DEBIT';
    const openingRow: TAccountSideLine = {
      label: 'Balance b/d',
      amount: openingBalance.abs(),
      entryId: null,
      entryDate: null,
      referenceNumber: null,
    };
    (openingSide === 'DEBIT' ? debits : credits).push(openingRow);
  }

  for (const line of lines) {
    const row: TAccountSideLine = {
      label: line.counterAccountSummary,
      amount: line.debit.greaterThan(ZERO) ? line.debit : line.credit,
      entryId: line.entryId,
      entryDate: line.entryDate,
      referenceNumber: line.referenceNumber,
    };
    if (line.debit.greaterThan(ZERO)) {
      debits.push(row);
    } else if (line.credit.greaterThan(ZERO)) {
      credits.push(row);
    }
    // A zero-value line belongs on neither side. It cannot be drawn as a
    // debit or a credit without asserting a direction it does not have.
  }

  const debitSum = debits.reduce((sum, row) => sum.plus(row.amount), ZERO);
  const creditSum = credits.reduce((sum, row) => sum.plus(row.amount), ZERO);

  let balancingSide: NormalBalance | null = null;
  let closingSide: NormalBalance | null = null;
  let balancingAmount = ZERO;

  if (debitSum.greaterThan(creditSum)) {
    balancingSide = 'CREDIT';
    closingSide = 'DEBIT';
    balancingAmount = debitSum.minus(creditSum);
  } else if (creditSum.greaterThan(debitSum)) {
    balancingSide = 'DEBIT';
    closingSide = 'CREDIT';
    balancingAmount = creditSum.minus(debitSum);
  }

  if (balancingSide) {
    (balancingSide === 'DEBIT' ? debits : credits).push({
      label: 'Balance c/d',
      amount: balancingAmount,
      entryId: null,
      entryDate: null,
      referenceNumber: null,
    });
  }

  const total = debitSum.greaterThan(creditSum) ? debitSum : creditSum;

  return {
    accountId: account.id,
    accountCode: account.code,
    accountName: account.name,
    accountType: account.type,
    normalBalance,
    debits,
    credits,
    debitTotal: total,
    creditTotal: total,
    balancingSide,
    balancingAmount,
    closingSide,
    closingAmount: balancingAmount,
    verdict:
      closingSide === null
        ? `${account.name} closes at zero — the two sides are equal, so there is nothing to ` +
          'carry down.'
        : `${account.name} closes with a ${closingSide === 'DEBIT' ? 'debit' : 'credit'} ` +
          `balance of ${closingBalance.abs().toFixed(2)}, carried down on the ` +
          `${balancingSide === 'DEBIT' ? 'debit' : 'credit'} side. That is the ` +
          `${closingSide === normalBalance ? 'normal' : 'OPPOSITE of the normal'} side for ` +
          `this account.`,
  };
}

function assertPeriod(period: LedgerPeriodInput): void {
  if (period.startDate > period.endDate) {
    throw new ValidationError('The start date comes after the end date. Swap the two.');
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Builders
// ─────────────────────────────────────────────────────────────────────────

/** FR-50 — one account's ledger for one period. */
export async function buildAccountLedger(
  deps: LedgerDeps,
  input: AccountLedgerInput,
  generatedAt: Date,
): Promise<AccountLedgerReport> {
  assertPeriod(input);

  // Caller-supplied id: an unknown one is an ordinary failure mode, not a
  // broken seed, so it is a typed NotFoundError rather than a Prisma throw
  // (the same distinction `getFounderEquityStatement` draws).
  const account = await deps.accounts.findById(input.accountId);
  if (!account) {
    throw new NotFoundError(`Account ${input.accountId} does not exist`);
  }

  const [openingBalance, independentClosingBalance, sourceLines] = await Promise.all([
    // The instant BEFORE the period opens. `instantBefore` rather than a
    // day's subtraction: the period start is already the first moment of
    // its day, so one millisecond earlier is the last moment of the
    // previous one, whatever the calendar does around it.
    deps.balances.getAccountBalance(account.id, instantBefore(input.startDate)),
    deps.balances.getAccountBalance(account.id, input.endDate),
    deps.reports.findLedgerLines({
      accountIds: [account.id],
      from: input.startDate,
      to: input.endDate,
    }),
  ]);

  const { lines, totalDebits, totalCredits, closingBalance } = buildLines(
    account,
    sourceLines,
    openingBalance,
  );

  return {
    header: makeLedgerHeader({
      statement: 'ACCOUNT_LEDGER',
      title: `${account.name} — Ledger`,
      period: input,
      generatedAt,
    }),
    accountId: account.id,
    accountCode: account.code,
    accountName: account.name,
    accountType: account.type,
    normalBalance: normalBalanceOf(account.type),
    periodStart: input.startDate,
    periodEnd: input.endDate,
    openingBalance,
    lines,
    totalDebits,
    totalCredits,
    netMovement: closingBalance.minus(openingBalance),
    closingBalance,
    reconciliation: reconcile({
      accountName: account.name,
      openingBalance,
      totalDebits,
      totalCredits,
      closingBalance,
      independentClosingBalance,
    }),
    tAccount: buildTAccount({ account, openingBalance, lines, closingBalance }),
  };
}

/**
 * FR-52 — every account's ledger for one period, in one response.
 *
 * Archived accounts are INCLUDED, for the same reason every statement
 * includes them (see statement-data.ts): archiving retires an account from
 * the pickers, it does not erase what the account still holds, and a
 * General Ledger that silently omitted a retired account's residual
 * balance would fail to cross-foot with nothing pointing at why. Accounts
 * with neither an opening balance nor a posting in the period are dropped
 * instead — they have no history to show, so listing them would bury the
 * accounts that do.
 */
export async function buildGeneralLedger(
  deps: LedgerDeps,
  input: GeneralLedgerInput,
  generatedAt: Date,
): Promise<GeneralLedgerReport> {
  assertPeriod(input);

  const requested = input.accountIds ? new Set(input.accountIds) : null;
  const allAccounts = await deps.accounts.findMany({ includeArchived: true });
  const accounts = allAccounts
    .filter((account) => (requested ? requested.has(account.id) : true))
    .filter((account) => (input.type ? account.type === input.type : true))
    .sort((a, b) => a.code.localeCompare(b.code));

  if (accounts.length === 0) {
    return emptyGeneralLedger(input, generatedAt);
  }

  const accountIds = accounts.map((account) => account.id);
  const [openings, closings, sourceLines] = await Promise.all([
    Promise.all(
      accounts.map((account) =>
        deps.balances.getAccountBalance(account.id, instantBefore(input.startDate)),
      ),
    ),
    Promise.all(
      accounts.map((account) => deps.balances.getAccountBalance(account.id, input.endDate)),
    ),
    // ONE query for every account's lines, then grouped in memory —
    // deliberately not a query per account. Grouping is free; a round trip
    // per account is not, and the chart is the only thing that grows.
    deps.reports.findLedgerLines({ accountIds, from: input.startDate, to: input.endDate }),
  ]);

  const linesByAccount = new Map<string, LedgerSourceLine[]>();
  for (const line of sourceLines) {
    const existing = linesByAccount.get(line.accountId);
    if (existing) {
      existing.push(line);
    } else {
      linesByAccount.set(line.accountId, [line]);
    }
  }

  const result: GeneralLedgerAccount[] = [];
  let totalDebits = ZERO;
  let totalCredits = ZERO;
  let accountsWithActivity = 0;
  let allAccountsReconcile = true;

  for (const [index, account] of accounts.entries()) {
    const openingBalance = openings[index]!;
    const accountLines = linesByAccount.get(account.id) ?? [];
    if (!input.includeEmptyAccounts && accountLines.length === 0 && openingBalance.isZero()) {
      continue;
    }

    const built = buildLines(account, accountLines, openingBalance);
    const reconciles = built.closingBalance.equals(closings[index]!);
    if (!reconciles) allAccountsReconcile = false;
    if (accountLines.length > 0) accountsWithActivity += 1;

    totalDebits = totalDebits.plus(built.totalDebits);
    totalCredits = totalCredits.plus(built.totalCredits);

    result.push({
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      accountType: account.type,
      normalBalance: normalBalanceOf(account.type),
      openingBalance,
      lines: built.lines,
      totalDebits: built.totalDebits,
      totalCredits: built.totalCredits,
      netMovement: built.closingBalance.minus(openingBalance),
      closingBalance: built.closingBalance,
      reconciles,
    });
  }

  const crossFootDifference = totalDebits.minus(totalCredits);
  const crossFootAgrees = crossFootDifference.isZero();

  return {
    header: makeLedgerHeader({
      statement: 'GENERAL_LEDGER',
      title: 'General Ledger',
      period: input,
      generatedAt,
    }),
    periodStart: input.startDate,
    periodEnd: input.endDate,
    accounts: result,
    totalDebits,
    totalCredits,
    crossFootDifference,
    crossFootAgrees,
    // The cross-foot is only a real check when the whole chart is in view.
    // A filtered General Ledger holds part of some entries and not their
    // other side, so its two column totals SHOULD differ — reporting that
    // as "not balanced" would be a false alarm on every filtered read.
    crossFootVerdict: crossFootVerdictFor({
      filtered: Boolean(requested || input.type),
      agrees: crossFootAgrees,
      totalDebits,
      totalCredits,
      difference: crossFootDifference,
    }),
    accountsWithActivity,
    allAccountsReconcile,
  };
}

function crossFootVerdictFor(params: {
  filtered: boolean;
  agrees: boolean;
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  difference: Prisma.Decimal;
}): string {
  if (params.filtered) {
    return (
      `Filtered to selected accounts, so the two column totals are not expected to agree: ` +
      `postings totalling ${params.totalDebits.toFixed(2)} on the debit side and ` +
      `${params.totalCredits.toFixed(2)} on the credit side are listed, and the other side of ` +
      'some of those entries sits in an account that was left out. Clear the filter to check ' +
      'that the period cross-foots.'
    );
  }
  return params.agrees
    ? `Cross-foots. Postings in this period total ${params.totalDebits.toFixed(2)} on each ` +
        'side, which they must — every entry balances by itself, so any whole set of them does.'
    : `DOES NOT cross-foot. Postings in this period total ${params.totalDebits.toFixed(2)} on ` +
        `the debit side against ${params.totalCredits.toFixed(2)} on the credit side, a ` +
        `difference of ${params.difference.abs().toFixed(2)}. Every posted entry balances by ` +
        'itself, so a difference here means a line was written to the ledger outside the ' +
        'application — run the Verification Report before relying on any statement.';
}

function emptyGeneralLedger(input: GeneralLedgerInput, generatedAt: Date): GeneralLedgerReport {
  return {
    header: makeLedgerHeader({
      statement: 'GENERAL_LEDGER',
      title: 'General Ledger',
      period: input,
      generatedAt,
    }),
    periodStart: input.startDate,
    periodEnd: input.endDate,
    accounts: [],
    totalDebits: ZERO,
    totalCredits: ZERO,
    crossFootDifference: ZERO,
    crossFootAgrees: true,
    crossFootVerdict:
      'No accounts match this selection, so there is nothing to cross-foot. Widen the filter ' +
      'to see the period.',
    accountsWithActivity: 0,
    allAccountsReconcile: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Service
// ─────────────────────────────────────────────────────────────────────────

/**
 * Its own service rather than two more methods on `ReportServiceImpl`.
 *
 * `ReportServiceImpl` is assembled around the statement builders and
 * carries seven collaborators most of which a ledger never touches (the
 * founder repository, the loan split provider, the account resolver). A
 * ledger needs three. Constructing it separately keeps that honest and
 * keeps a test able to scope a ledger to a transaction without standing up
 * the statements' whole dependency graph.
 */
export class LedgerServiceImpl implements LedgerService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly reports: ReportRepository = reportRepository,
    private readonly events: EventPublisher = eventBus,
  ) {}

  private get deps(): LedgerDeps {
    return { accounts: this.accounts, balances: this.balances, reports: this.reports };
  }

  async getAccountLedger(input: AccountLedgerInput): Promise<AccountLedgerReport> {
    const report = await buildAccountLedger(this.deps, input, new Date());
    this.events.publish(createEvent('report.generated', { reportType: 'account-ledger' }));
    return report;
  }

  async getGeneralLedger(input: GeneralLedgerInput): Promise<GeneralLedgerReport> {
    const report = await buildGeneralLedger(this.deps, input, new Date());
    this.events.publish(createEvent('report.generated', { reportType: 'general-ledger' }));
    return report;
  }
}

export const ledgerService = new LedgerServiceImpl();
