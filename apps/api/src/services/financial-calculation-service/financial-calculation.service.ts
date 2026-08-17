import { Prisma } from '@prisma/client';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type { FinancialCalculationService, PositionSummary, RunwayFigure } from './types.js';

const ZERO = new Prisma.Decimal(0);

export class FinancialCalculationServiceImpl implements FinancialCalculationService {
  // `AccountResolver` is deliberately NOT a dependency any more. This
  // service used to resolve the FIXED_ASSET role to find the one account it
  // summed; it now classifies the whole chart by type (R-11), and a
  // position figure that singled out any one role would be the same bug in
  // a new place.
  constructor(
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly accounts: AccountRepository = accountRepository,
  ) {}

  /**
   * The founder's position (FR-174), derived from the ledger by account
   * TYPE rather than from any one account.
   *
   * ── Why this does not call the Balance Sheet builder ─────────────────
   *
   * The dashboard and the Balance Sheet must agree, and the tempting way
   * to guarantee that is to have one call the other. That would not be
   * agreement — it would be one figure rendered twice, and it would hide
   * exactly the class of bug this method was written to fix. So this walks
   * the chart itself, and a test asserts the answer equals the Balance
   * Sheet's equity for the same date. Two independent derivations that
   * match is evidence; one derivation displayed in two places is not.
   *
   * ── Why by type, and never by code ───────────────────────────────────
   *
   * R-11. `AccountType.OTHER` was just retired — 3900 moved to EQUITY,
   * 7100/7200/7300 to REVENUE — and anything that had pinned those
   * classifications to account numbers changed meaning silently on the day
   * the seed changed. Type is the ledger's own answer to "what kind of
   * thing is this", and the five types are exhaustive.
   *
   * Contra accounts need no special handling, and that is worth saying
   * because it looks like an omission. Accumulated Depreciation is
   * ASSET-typed and carries a credit balance, so in its OWN normal
   * direction its balance is already negative; adding it to the asset
   * total nets it against the asset it reduces. The Balance Sheet relies
   * on exactly the same property.
   *
   * Archived accounts are INCLUDED, for the reason `statement-data.ts`
   * documents at length: archiving retires an account from the pickers a
   * founder posts through, it does not erase what the account still holds.
   * Leaving an archived account's residual balance out would put this
   * figure at odds with the Balance Sheet, with nothing on either screen
   * pointing at why.
   */
  async getMoneySnapshot(asOf?: Date): Promise<PositionSummary> {
    const [moneyLocations, accounts] = await Promise.all([
      this.balances.getAllMoneyAccountBalances(asOf),
      this.accounts.findMany({ includeArchived: true }),
    ]);

    const totalLiquid = moneyLocations.reduce((sum, l) => sum.plus(l.balance), ZERO);

    // One balance query per account, run concurrently — the same shape and
    // the same trade-off `loadAccountBalances` documents. Each result maps
    // to its account by position from a single `Promise.all`, which
    // preserves input order.
    const balances = await Promise.all(
      accounts.map((account) => this.balances.getAccountBalance(account.id, asOf)),
    );

    let totalAssets = ZERO;
    let totalLiabilities = ZERO;
    let equityAccounts = ZERO;
    let unclosedEarnings = ZERO;

    accounts.forEach((account, index) => {
      // Every balance arrives in the account's own normal-balance
      // direction, so each running total is a plain addition and there is
      // no sign convention here to get backwards.
      const balance = balances[index]!;
      switch (account.type) {
        case 'ASSET':
          totalAssets = totalAssets.plus(balance);
          break;
        case 'LIABILITY':
          totalLiabilities = totalLiabilities.plus(balance);
          break;
        case 'EQUITY':
          equityAccounts = equityAccounts.plus(balance);
          break;
        // The temporary accounts. No close engine has run in this build, so
        // revenue and expense balances are real and sitting there — they
        // are earnings not yet moved into equity. Leaving them out would
        // not make the figure cleaner, it would make it wrong by exactly
        // the profit earned to date. The Balance Sheet carries the same
        // amount as an explicit "not yet closed to equity" equity line.
        case 'REVENUE':
          unclosedEarnings = unclosedEarnings.plus(balance);
          break;
        case 'EXPENSE':
          unclosedEarnings = unclosedEarnings.minus(balance);
          break;
      }
    });

    const totalEquity = equityAccounts.plus(unclosedEarnings);
    const totalNetWorth = totalAssets.minus(totalLiabilities);

    return {
      moneyLocations,
      totalLiquid,
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalNetWorth,
      positionTiesOut: totalNetWorth.equals(totalEquity),
    };
  }

  async getRunway(trailingMonths = 3): Promise<RunwayFigure> {
    const liquidBalance = await this.balances.getTotalLiquidBalance();

    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - trailingMonths);

    const { debit: totalExpense } = await this.journalLines.aggregateDebitCredit({
      journalEntry: { entryType: 'EXPENSE', entryDate: { gte: since } },
    });
    const avgMonthlyExpense = totalExpense.dividedBy(trailingMonths);

    return {
      liquidBalance,
      avgMonthlyExpense,
      runwayMonths: avgMonthlyExpense.isZero() ? null : liquidBalance.dividedBy(avgMonthlyExpense),
    };
  }
}

export const financialCalculationService = new FinancialCalculationServiceImpl();
