import { Prisma } from '@prisma/client';
import { NotFoundError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import type {
  BalanceEngine,
  FounderEquityBalance,
  MoneyAccountBalance,
  TrialBalanceTotals,
} from './types.js';

/** ASSET and EXPENSE accounts are debit-normal; everything else (LIABILITY,
 * EQUITY, REVENUE, OTHER) is credit-normal — standard double-entry
 * convention, not an N-FOS-specific rule. Deliberately re-declared here
 * rather than imported from src/verification/balance-utils.ts: that
 * module is an intentionally independent second computation (see its own
 * file comment) and must never share code with the production balance
 * path it's meant to cross-check. */
function isDebitNormal(accountType: string): boolean {
  return accountType === 'ASSET' || accountType === 'EXPENSE';
}

/**
 * The one place the point-in-time filter is expressed (TR §5.2). Declared
 * once so every balance method restricts by the SAME rule — an `asOf` that
 * meant `<=` in one method and `<` in another would produce reports that
 * disagree with each other by one day's postings, which is exactly the kind
 * of discrepancy nobody finds until an accountant does.
 *
 * Filters `entryDate`, the business-effective date, never `serverCreatedAt`:
 * a June report must include a June entry recorded in July, and must exclude
 * a July entry recorded in June. Inclusive of the date itself — "as of 30
 * June" means the position at the END of 30 June.
 */
function asOfFilter(asOf?: Date): { journalEntry?: { entryDate: { lte: Date } } } {
  return asOf ? { journalEntry: { entryDate: { lte: asOf } } } : {};
}

/**
 * Single production source for every balance (Architecture §31: no stored
 * balance column anywhere — every balance is always SUM(debit)-SUM(credit),
 * or the equity-side inverse, computed live from journal_lines). Every
 * other service, every API route, and every future UI screen reads
 * balances ONLY through this class — never re-derives one independently
 * (Development Specification: "never calculate balances in controllers,
 * never calculate balances in React, never calculate balances in API
 * routes").
 *
 * Deliberately NOT shared with apps/api/src/verification/balance-utils.ts:
 * that module exists specifically to be an INDEPENDENT second computation
 * (Prisma aggregate + raw SQL, cross-checked against each other) so a bug
 * in production balance logic wouldn't also silently pass the verification
 * framework's own audit. Sharing code between "the number the app shows"
 * and "the number that proves the app is right" would defeat the entire
 * point of that independence (DECISIONS.md: "Verification framework
 * re-derives invariants independently, never trusts the triggers").
 */
export class BalanceEngineImpl implements BalanceEngine {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly founders: FounderRepository = founderRepository,
    private readonly journalLines: JournalLineRepository = journalLineRepository,
  ) {}

  async getMoneyAccountBalance(moneyAccountId: string, asOf?: Date): Promise<Prisma.Decimal> {
    const { debit, credit } = await this.journalLines.aggregateDebitCredit({
      moneyAccountId,
      ...asOfFilter(asOf),
    });
    // Asset normal balance: debit increases, credit decreases.
    return debit.minus(credit);
  }

  /** Retained as a named method because the Bank Reconciliation Engine reads
   * far better calling it than passing a second positional argument, and
   * because it already had callers. It is not a second implementation —
   * it delegates. */
  async getMoneyAccountBalanceAsOf(
    moneyAccountId: string,
    asOfDate: Date,
  ): Promise<Prisma.Decimal> {
    return this.getMoneyAccountBalance(moneyAccountId, asOfDate);
  }

  async getAllMoneyAccountBalances(asOf?: Date): Promise<MoneyAccountBalance[]> {
    const moneyAccounts = await this.moneyAccounts.findMany();
    // Performance review (2026-07-16): N+1 by nature (one balance query per
    // account), but each result maps to its account by explicit key
    // (moneyAccountId), never by array position — so running them
    // concurrently via Promise.all is a safe latency win with zero
    // correctness risk, unlike batching the underlying INSERTs would be
    // (see JournalPostingService's postWithinTransaction for that
    // trade-off, rejected for exactly the opposite reason: order
    // ambiguity). A single GROUP BY query would eliminate the N+1 entirely,
    // but would mean re-deriving the debit/credit sign convention outside
    // getMoneyAccountBalance — the "never duplicate financial logic" rule
    // is worth more here than shaving one query, at Phase 1A's actual
    // scale (Architecture Audit F30: not a real bottleneck).
    const balances = await Promise.all(
      moneyAccounts.map(async (account) => ({
        moneyAccountId: account.id,
        name: account.name,
        type: account.type,
        balance: await this.getMoneyAccountBalance(account.id, asOf),
      })),
    );
    return balances;
  }

  async getTotalLiquidBalance(asOf?: Date): Promise<Prisma.Decimal> {
    const balances = await this.getAllMoneyAccountBalances(asOf);
    return balances.reduce((sum, b) => sum.plus(b.balance), new Prisma.Decimal(0));
  }

  /** Returns the account's balance in its own normal-balance direction —
   * positive when the account is in its expected debit or credit position,
   * whichever that is for its type. Debit-normal (ASSET, EXPENSE): debit -
   * credit. Credit-normal (LIABILITY, EQUITY, REVENUE, OTHER): credit -
   * debit. */
  async getAccountBalance(accountId: string, asOf?: Date): Promise<Prisma.Decimal> {
    const account = await this.accounts.getByIdOrThrow(accountId);
    const { debit, credit } = await this.journalLines.aggregateDebitCredit({
      accountId,
      ...asOfFilter(asOf),
    });
    return isDebitNormal(account.type) ? debit.minus(credit) : credit.minus(debit);
  }

  async getAccountMovementForPeriod(
    accountId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Prisma.Decimal> {
    const account = await this.accounts.getByIdOrThrow(accountId);
    const { debit, credit } = await this.journalLines.aggregateDebitCredit({
      accountId,
      journalEntry: { entryDate: { gte: startDate, lte: endDate } },
    });
    return isDebitNormal(account.type) ? debit.minus(credit) : credit.minus(debit);
  }

  async getFounderEquity(founderId: string, asOf?: Date): Promise<FounderEquityBalance> {
    const founder = await this.founders.findById(founderId);
    if (!founder) {
      throw new NotFoundError(`Founder ${founderId} does not exist`);
    }

    const capitalAccount = await this.accounts.findFirstByFounderAndSubtype(founderId, 'CAPITAL');
    const profitShareAccount = await this.accounts.findFirstByFounderAndSubtype(
      founderId,
      'PROFIT_SHARE',
    );
    if (!capitalAccount || !profitShareAccount) {
      throw new NotFoundError(
        `Founder ${founder.name} is missing a Capital or Profit Share account in the Chart ` +
          'of Accounts — the seed did not complete correctly for this founder',
      );
    }

    const capitalBalance = await this.getAccountBalance(capitalAccount.id, asOf);
    const profitShareBalance = await this.getAccountBalance(profitShareAccount.id, asOf);

    return {
      founderId,
      founderName: founder.name,
      capitalBalance,
      profitShareBalance,
      totalEquity: capitalBalance.plus(profitShareBalance),
    };
  }

  async getAllFounderEquity(asOf?: Date): Promise<FounderEquityBalance[]> {
    const founders = await this.founders.findAll();
    // Same reasoning as getAllMoneyAccountBalances above — safe to run
    // concurrently (exactly 2 founders, ever, per SEC-01, so this is
    // negligible either way, but the pattern should stay consistent).
    const results = await Promise.all(
      founders.map((founder) => this.getFounderEquity(founder.id, asOf)),
    );
    return results;
  }

  async getTrialBalanceTotals(asOf?: Date): Promise<TrialBalanceTotals> {
    const { debit: totalDebit, credit: totalCredit } = await this.journalLines.aggregateDebitCredit(
      asOfFilter(asOf),
    );
    return { totalDebit, totalCredit, balanced: totalDebit.equals(totalCredit) };
  }
}

export const balanceEngine = new BalanceEngineImpl();
