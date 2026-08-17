import type { Account, Prisma } from '@prisma/client';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import {
  addFigures,
  figureOf,
  isDebitNormal,
  subtractFigures,
  zeroFigure,
} from './statement-support.js';
import type { StatementFigure } from './types.js';

/**
 * The fetching half of the financial statements: it gets every account and
 * its position, once, so a statement builder can classify rows it already
 * has instead of issuing a query per section.
 *
 * Every figure it produces comes from Balance Engine (A2, Architecture
 * §31) — this module chooses WHICH balances a statement needs and at which
 * dates, never how a balance is computed.
 */

export interface StatementDataDeps {
  accounts: AccountRepository;
  founders: FounderRepository;
  balances: BalanceEngine;
  journalLines: JournalLineRepository;
}

/** An account together with its figure, in the account's OWN normal-balance
 * direction — positive when it sits where its type expects it to. */
export interface AccountFigure {
  account: Account;
  figure: StatementFigure;
}

/**
 * ARCHIVED ACCOUNTS ARE INCLUDED, deliberately and unlike every ordinary
 * account listing in this codebase.
 *
 * Archiving retires an account from the pickers a user posts through; it
 * does not, and must not, erase what the account still holds. An archived
 * account carrying a residual balance that a statement left out would make
 * the Balance Sheet fail its own equation and the Trial Balance fail its
 * own totals — with no line anywhere pointing at the cause. Zero-balance
 * lines are dropped from every statement anyway, so an account that was
 * archived after being emptied never appears regardless.
 */
async function allAccounts(deps: StatementDataDeps): Promise<Account[]> {
  return deps.accounts.findMany({ includeArchived: true });
}

/**
 * Every account's BALANCE as of a date, and optionally as of a comparative
 * date (FR-150's comparative column).
 *
 * N+1 by nature — one balance query per account per date — and run
 * concurrently for the same reason `getAllMoneyAccountBalances` documents:
 * each result maps to its account by array position from a single
 * `Promise.all`, which preserves input order, so concurrency is a pure
 * latency win with no ordering risk. A single GROUP BY would remove the
 * N+1 and would mean re-deriving the normal-balance sign convention
 * outside Balance Engine, which is a worse trade at a chart of a few dozen
 * accounts.
 */
export async function loadAccountBalances(
  deps: StatementDataDeps,
  asOf: Date,
  comparativeAsOf?: Date,
): Promise<AccountFigure[]> {
  const accounts = await allAccounts(deps);
  const [current, comparative] = await Promise.all([
    Promise.all(accounts.map((account) => deps.balances.getAccountBalance(account.id, asOf))),
    comparativeAsOf
      ? Promise.all(
          accounts.map((account) => deps.balances.getAccountBalance(account.id, comparativeAsOf)),
        )
      : Promise.resolve(null),
  ]);

  return accounts.map((account, index) => ({
    account,
    figure: figureOf(current[index]!, comparative ? comparative[index]! : null),
  }));
}

/**
 * The undistributed-earnings slice of equity — what the Statement of
 * Retained Earnings rolls forward, and what the Balance Sheet's equity
 * section must show the same figure for (AC-165).
 *
 * It is deliberately BROADER than the Retained Earnings account alone,
 * because in this chart undistributed profit lives in three places at
 * once:
 *
 *   - the Retained Earnings account itself;
 *   - each owner's Profit Share account, holding profit allocated to them
 *     but not yet withdrawn (credit-normal here — see prisma/seed.ts);
 *   - the temporary accounts, holding earnings no period close has moved
 *     into equity yet. No close engine has run in this build, so in
 *     practice this is where most of it is.
 *
 * Income Summary is EXCLUDED. It is the close's own clearing account, zero
 * except mid-close, and the Income Statement excludes it too — including
 * it here and not there would make the two statements disagree by whatever
 * happened to be sitting in it.
 *
 * Defined exactly once, here, and called by both statements. Two
 * definitions of "retained earnings" that drifted apart would produce a
 * cross-statement tie-out that fails for a reason no reader could find.
 */
export function retainedEarningsBlockOf(
  rows: AccountFigure[],
  hasComparative: boolean,
): StatementFigure {
  let block = zeroFigure(hasComparative);
  for (const { account, figure } of rows) {
    if (account.systemRole === 'INCOME_SUMMARY') continue;
    switch (account.type) {
      case 'EQUITY':
        if (account.systemRole === 'RETAINED_EARNINGS' || account.systemRole === 'OWNER_DRAWINGS') {
          block = addFigures(block, figure);
        }
        break;
      // Every REVENUE account, operating or not: a gain on disposal is
      // undistributed profit exactly as much as a project invoice is, and
      // this block has to hold the same earnings the close will eventually
      // move into equity.
      case 'REVENUE':
        block = addFigures(block, figure);
        break;
      case 'EXPENSE':
        block = subtractFigures(block, figure);
        break;
      default:
        break;
    }
  }
  return block;
}

export interface StatementPeriod {
  startDate: Date;
  endDate: Date;
}

/**
 * Every account's MOVEMENT over a period, and optionally over a
 * comparative period (FR-152's comparative periods). Same sign convention
 * and same concurrency reasoning as `loadAccountBalances`.
 */
export async function loadAccountMovements(
  deps: StatementDataDeps,
  period: StatementPeriod,
  comparativePeriod?: StatementPeriod,
): Promise<AccountFigure[]> {
  const accounts = await allAccounts(deps);
  const [current, comparative] = await Promise.all([
    Promise.all(
      accounts.map((account) =>
        deps.balances.getAccountMovementForPeriod(account.id, period.startDate, period.endDate),
      ),
    ),
    comparativePeriod
      ? Promise.all(
          accounts.map((account) =>
            deps.balances.getAccountMovementForPeriod(
              account.id,
              comparativePeriod.startDate,
              comparativePeriod.endDate,
            ),
          ),
        )
      : Promise.resolve(null),
  ]);

  return accounts.map((account, index) => ({
    account,
    figure: figureOf(current[index]!, comparative ? comparative[index]! : null),
  }));
}

/**
 * The raw debit and credit totals posted to one account over a period,
 * WITHOUT the normal-balance netting Balance Engine applies.
 *
 * The Statement of Retained Earnings needs the two sides separately and
 * cannot use a net movement: a credit to an owner's share is earnings
 * arriving and a debit is a distribution leaving, and they are different
 * lines on the statement (F-10). A net movement of zero could be no
 * activity at all, or a full year's earnings entirely withdrawn — the
 * roll-forward has to tell those apart.
 *
 * This is not a second balance implementation: nothing here is netted,
 * signed, or interpreted. It returns the two column totals exactly as the
 * repository sums them.
 */
export async function loadPeriodDebitCredit(
  deps: StatementDataDeps,
  accountId: string,
  period: StatementPeriod,
  extraEntryFilter: Prisma.JournalEntryWhereInput = {},
): Promise<{ debit: Prisma.Decimal; credit: Prisma.Decimal }> {
  return deps.journalLines.aggregateDebitCredit({
    accountId,
    journalEntry: {
      entryDate: { gte: period.startDate, lte: period.endDate },
      ...extraEntryFilter,
    },
  });
}

/**
 * An account's balance as of a date, restricted to entries matching an
 * extra filter — the one thing Balance Engine's `asOf` cannot express, and
 * needed by exactly one caller: the Unadjusted trial balance (FR-61,
 * AC-079), which is the whole ledger MINUS the entries flagged
 * `isAdjusting`.
 *
 * The sign convention is applied here rather than in Balance Engine
 * because this is not a balance the application ever acts on — it is a
 * presentation variant of one report, and pushing an entry-shaped filter
 * down into the engine every service reads balances through would widen a
 * deliberately narrow interface for a single report's toggle. The
 * convention itself is the one `isDebitNormal` states once for this whole
 * module, never a second copy.
 *
 * `asOf` is optional and means exactly what it means everywhere else: an
 * omitted `asOf` applies no date filter at all, matching Balance Engine's
 * own behaviour, so the Unadjusted and Adjusted views of an undated trial
 * balance cover the same set of entries and differ only by the flag.
 */
export async function loadFilteredBalance(
  deps: StatementDataDeps,
  account: Account,
  asOf: Date | undefined,
  entryFilter: Prisma.JournalEntryWhereInput,
): Promise<Prisma.Decimal> {
  const { debit, credit } = await deps.journalLines.aggregateDebitCredit({
    accountId: account.id,
    journalEntry: { ...(asOf ? { entryDate: { lte: asOf } } : {}), ...entryFilter },
  });
  return isDebitNormal(account.type) ? debit.minus(credit) : credit.minus(debit);
}
