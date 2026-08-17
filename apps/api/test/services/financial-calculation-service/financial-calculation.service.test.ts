import { describe, it, expect, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { FinancialCalculationServiceImpl } from '../../../src/services/financial-calculation-service/financial-calculation.service.js';
import { buildBalanceSheet } from '../../../src/services/report-service/balance-sheet.js';
import { loanRegisterSplitProvider } from '../../../src/services/report-service/loan-split-provider.js';
import type { Account } from '@prisma/client';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { JournalLineRepository } from '../../../src/repositories/journal-line-repository/types.js';
import type { BalanceEngine } from '../../../src/services/balance-engine/types.js';

const dbAvailable = await isLiveDatabaseAvailable();

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/** An AccountRepository that knows only the accounts a test names. */
function stubAccounts(accounts: { id: string; type: Account['type'] }[]): AccountRepository {
  return {
    findMany: vi.fn().mockResolvedValue(accounts),
    findByCode: vi.fn(),
    findById: vi.fn(),
    findFirstByFounderAndSubtype: vi.fn(),
  } as unknown as AccountRepository;
}

function buildCalc(repos: ReturnType<typeof txRepositories>): FinancialCalculationServiceImpl {
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  return new FinancialCalculationServiceImpl(repos.journalLines, balances, repos.accounts);
}

describe.skipIf(!dbAvailable)('FinancialCalculationServiceImpl (live database)', () => {
  it('reports assets, liabilities and a net worth that is a real subtraction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const calc = buildCalc(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });
      const fixedAssetsAccount = await tx.account.findUniqueOrThrow({ where: { code: '1500' } });

      // Snapshot BEFORE posting this test's own fixtures and assert the
      // DELTA, not an absolute total -- a shared dev database can already
      // carry real, permanently-immutable history (Trigger 5) from prior
      // live verification runs, so "the whole business's total liquid
      // cash is exactly X" can never be a safe assumption here. The
      // arithmetic relationship (BR-18) is what this test actually
      // verifies, and a delta proves it identically without requiring a
      // pristine database.
      const before = await calc.getMoneySnapshot();

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '100000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);
      await posting.post({
        entryType: 'ASSET_CONVERSION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: fixedAssetsAccount.id, debit: '30000.00' },
          { accountId: bankGL.id, credit: '30000.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const after = await calc.getMoneySnapshot();
      // 100,000 in, of which 30,000 was converted to a fixed asset.
      expect(after.totalLiquid.minus(before.totalLiquid).toFixed(2)).toBe('70000.00');
      // `totalAssets` is now EVERY asset, so the conversion moved value
      // between two asset accounts and changed the total by nothing. Under
      // the old definition — the fixed-asset account alone — this delta was
      // 30,000, and net worth was liquid PLUS that, which counted the
      // 70,000 of remaining cash and the 30,000 of asset and then added the
      // 30,000 a second time.
      expect(after.totalAssets.minus(before.totalAssets).toFixed(2)).toBe('100000.00');
      expect(after.totalLiabilities.minus(before.totalLiabilities).toFixed(2)).toBe('0.00');
      expect(after.totalNetWorth.minus(before.totalNetWorth).toFixed(2)).toBe('100000.00');
      // The capital credit lands in equity, so the independently derived
      // equity figure moves by the same amount.
      expect(after.totalEquity.minus(before.totalEquity).toFixed(2)).toBe('100000.00');
      expect(after.positionTiesOut).toBe(true);
    });
  });

  it('states the same net worth the Balance Sheet states for the same date', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const calc = buildCalc(repos);
      const balances = new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      );
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      // A liability and an expense, so the figure being compared is not the
      // trivial all-assets case that the old implementation would also have
      // got right by accident.
      const payable = await tx.account.findFirstOrThrow({ where: { type: 'LIABILITY' } });
      const expense = await tx.account.findFirstOrThrow({ where: { type: 'EXPENSE' } });

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '250000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '250000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);
      await posting.post({
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: expense.id, debit: '40000.00' },
          { accountId: payable.id, credit: '40000.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const asOf = new Date();
      const snapshot = await calc.getMoneySnapshot(asOf);
      const balanceSheet = await buildBalanceSheet(
        {
          accounts: repos.accounts,
          founders: repos.founders,
          balances,
          journalLines: repos.journalLines,
        },
        loanRegisterSplitProvider,
        { asOf },
        asOf,
      );

      // THE point of this test. The dashboard derives its position by
      // classifying the chart itself; the Balance Sheet derives equity
      // through sections, contra netting and a loan split. Neither calls
      // the other — if it did, this assertion would be a tautology and the
      // bug it guards (a dashboard net worth that excluded every liability
      // and was therefore always the higher of the two) would sail past it.
      expect(snapshot.totalNetWorth.toFixed(2)).toBe(balanceSheet.totalEquity.amount.toFixed(2));
      expect(snapshot.totalAssets.toFixed(2)).toBe(balanceSheet.totalAssets.amount.toFixed(2));
      expect(snapshot.totalLiabilities.toFixed(2)).toBe(
        balanceSheet.totalLiabilities.amount.toFixed(2),
      );
      expect(snapshot.positionTiesOut).toBe(true);
    });
  });
});

describe('FinancialCalculationServiceImpl.getRunway (CF-02)', () => {
  // getRunway deliberately aggregates expense history and liquid balance
  // GLOBALLY, business-wide, by design (Architecture CF-02) -- there is no
  // money-account or date-range scope that could isolate it from ambient
  // dev-database history the way the reconciliation tests scope by Money
  // Account. Fresh fixtures can only ever ADD to a shared dev database's
  // trailing-3-month expense total, never guarantee it's zero, so the
  // "null when there's no expense history" branch is exercised here
  // against fake repositories instead of the live database -- the same
  // isolation goal as the delta fix above (never assume the shared dev
  // database has no history), applied the way that fits a pure
  // division-by-zero guard rather than a real-Postgres arithmetic check.
  function buildFakeCalc(totalExpenseDebit: Prisma.Decimal, liquidBalance: Prisma.Decimal) {
    // getRunway never touches the Chart of Accounts, so an all-stub account
    // repository is honest here: a call to it would be a behaviour change,
    // and vi.fn() returning undefined would surface as one.
    const accounts = stubAccounts([]);
    const journalLines: JournalLineRepository = {
      create: vi.fn(),
      aggregateDebitCredit: vi.fn().mockResolvedValue({ debit: totalExpenseDebit, credit: d('0') }),
      findManyWithEntryDate: vi.fn(),
    };
    const balances: BalanceEngine = {
      getMoneyAccountBalance: vi.fn(),
      getMoneyAccountBalanceAsOf: vi.fn(),
      getAllMoneyAccountBalances: vi.fn(),
      getTotalLiquidBalance: vi.fn().mockResolvedValue(liquidBalance),
      getAccountBalance: vi.fn(),
      getAccountMovementForPeriod: vi.fn(),
      getFounderEquity: vi.fn(),
      getAllFounderEquity: vi.fn(),
      getTrialBalanceTotals: vi.fn(),
    };
    return new FinancialCalculationServiceImpl(journalLines, balances, accounts);
  }

  it('returns null when there is no expense history (CF-02)', async () => {
    const calc = buildFakeCalc(d('0'), d('50000'));
    const runway = await calc.getRunway();
    expect(runway.runwayMonths).toBeNull();
  });

  it('returns a computed runway when there is expense history', async () => {
    const calc = buildFakeCalc(d('9000'), d('60000'));
    const runway = await calc.getRunway(3);
    expect(runway.avgMonthlyExpense.toFixed(2)).toBe('3000.00');
    expect(runway.runwayMonths?.toFixed(2)).toBe('20.00');
  });
});

/**
 * The classification arithmetic, against fakes rather than Postgres.
 *
 * The live-database tests above are the ones that prove the dashboard and
 * the Balance Sheet agree, and they are skipped wherever no test database
 * is reachable — which is most machines, most of the time. A defect this
 * specific (a headline figure that omitted every liability) deserves at
 * least one test that runs everywhere, so these pin the sign conventions
 * and the type classification directly.
 */
describe('FinancialCalculationServiceImpl.getMoneySnapshot — classification (FR-174)', () => {
  interface FakeAccount {
    id: string;
    type: Account['type'];
    /** In the account's OWN normal-balance direction, as Balance Engine
     * returns it: positive when the account sits where its type expects. */
    balance: string;
  }

  function buildSnapshotCalc(fakes: FakeAccount[], liquid: string[] = []) {
    const accounts = stubAccounts(fakes.map(({ id, type }) => ({ id, type })));

    const byId = new Map(fakes.map((f) => [f.id, d(f.balance)]));
    const balances: BalanceEngine = {
      getMoneyAccountBalance: vi.fn(),
      getMoneyAccountBalanceAsOf: vi.fn(),
      getAllMoneyAccountBalances: vi.fn().mockResolvedValue(
        liquid.map((balance, index) => ({
          moneyAccountId: `money-${index}`,
          name: `Location ${index}`,
          type: 'BANK' as const,
          balance: d(balance),
        })),
      ),
      getTotalLiquidBalance: vi.fn(),
      getAccountBalance: vi.fn().mockImplementation((id: string) => byId.get(id) ?? d('0')),
      getAccountMovementForPeriod: vi.fn(),
      getFounderEquity: vi.fn(),
      getAllFounderEquity: vi.fn(),
      getTrialBalanceTotals: vi.fn(),
    };

    const journalLines: JournalLineRepository = {
      create: vi.fn(),
      aggregateDebitCredit: vi.fn(),
      findManyWithEntryDate: vi.fn(),
    };

    return new FinancialCalculationServiceImpl(journalLines, balances, accounts);
  }

  it('subtracts liabilities from assets — the defect this replaces did not', async () => {
    const calc = buildSnapshotCalc([
      { id: 'cash', type: 'ASSET', balance: '100000.00' },
      { id: 'receivable', type: 'ASSET', balance: '45000.00' },
      { id: 'van', type: 'ASSET', balance: '300000.00' },
      { id: 'payable', type: 'LIABILITY', balance: '60000.00' },
      { id: 'vat', type: 'LIABILITY', balance: '15000.00' },
      { id: 'capital', type: 'EQUITY', balance: '370000.00' },
    ]);

    const snapshot = await calc.getMoneySnapshot();
    expect(snapshot.totalAssets.toFixed(2)).toBe('445000.00');
    expect(snapshot.totalLiabilities.toFixed(2)).toBe('75000.00');
    // The figure a founder reads as "What I Actually Own". The old
    // implementation would have reported liquid + the van = 400,000 here:
    // higher than the truth, and higher by exactly the debts it ignored.
    expect(snapshot.totalNetWorth.toFixed(2)).toBe('370000.00');
    expect(snapshot.positionTiesOut).toBe(true);
  });

  it('counts earnings not yet closed to equity, so the position still ties out', async () => {
    const calc = buildSnapshotCalc([
      { id: 'cash', type: 'ASSET', balance: '180000.00' },
      { id: 'payable', type: 'LIABILITY', balance: '20000.00' },
      { id: 'capital', type: 'EQUITY', balance: '100000.00' },
      { id: 'sales', type: 'REVENUE', balance: '90000.00' },
      { id: 'rent', type: 'EXPENSE', balance: '30000.00' },
    ]);

    const snapshot = await calc.getMoneySnapshot();
    // No close engine has run, so revenue and expense balances are real and
    // sitting there. Dropping them would not make the figure tidier — it
    // would make it wrong by exactly the profit earned to date, and the two
    // independent derivations would stop agreeing.
    expect(snapshot.totalEquity.toFixed(2)).toBe('160000.00');
    expect(snapshot.totalNetWorth.toFixed(2)).toBe('160000.00');
    expect(snapshot.positionTiesOut).toBe(true);
  });

  it('nets a contra asset against what it reduces, with no special case', async () => {
    const calc = buildSnapshotCalc([
      // Accumulated Depreciation is ASSET-typed carrying a credit balance,
      // so in its own normal direction it is already negative. Adding it is
      // the netting; there is no sign flip here to get backwards.
      { id: 'van', type: 'ASSET', balance: '300000.00' },
      { id: 'accumulated-depreciation', type: 'ASSET', balance: '-50000.00' },
      { id: 'capital', type: 'EQUITY', balance: '250000.00' },
    ]);

    const snapshot = await calc.getMoneySnapshot();
    expect(snapshot.totalAssets.toFixed(2)).toBe('250000.00');
    expect(snapshot.totalNetWorth.toFixed(2)).toBe('250000.00');
  });

  it('treats liquid as a COMPONENT of assets, never as an addend beside them', async () => {
    const calc = buildSnapshotCalc(
      [
        { id: 'cash', type: 'ASSET', balance: '70000.00' },
        { id: 'van', type: 'ASSET', balance: '30000.00' },
        { id: 'capital', type: 'EQUITY', balance: '100000.00' },
      ],
      ['70000.00'],
    );

    const snapshot = await calc.getMoneySnapshot();
    expect(snapshot.totalLiquid.toFixed(2)).toBe('70000.00');
    // 100,000, not 170,000. Presenting liquid and assets as two things to
    // add together is exactly how the old figure counted cash twice.
    expect(snapshot.totalAssets.toFixed(2)).toBe('100000.00');
    expect(snapshot.totalNetWorth.toFixed(2)).toBe('100000.00');
  });

  it('reports a position that does not tie out rather than choosing a figure', async () => {
    // Only reachable if the ledger was edited outside the application —
    // every posted entry balances by itself (BR-01). The client has to be
    // able to SAY so; silently rendering whichever number looks more
    // plausible is how a wrong figure survives.
    const calc = buildSnapshotCalc([
      { id: 'cash', type: 'ASSET', balance: '100000.00' },
      { id: 'capital', type: 'EQUITY', balance: '90000.00' },
    ]);

    const snapshot = await calc.getMoneySnapshot();
    expect(snapshot.positionTiesOut).toBe(false);
    expect(snapshot.totalNetWorth.toFixed(2)).toBe('100000.00');
    expect(snapshot.totalEquity.toFixed(2)).toBe('90000.00');
  });

  it('classifies by type, never by account code (R-11)', async () => {
    // 3900 moved from the retired OTHER to EQUITY and 7100/7200/7300 to
    // REVENUE. Nothing here knows any of those numbers, so the retirement
    // could not change what this method counts.
    const calc = buildSnapshotCalc([
      { id: '3900', type: 'EQUITY', balance: '5000.00' },
      { id: '7100', type: 'REVENUE', balance: '12000.00' },
      { id: 'cash', type: 'ASSET', balance: '17000.00' },
    ]);

    const snapshot = await calc.getMoneySnapshot();
    expect(snapshot.totalEquity.toFixed(2)).toBe('17000.00');
    expect(snapshot.positionTiesOut).toBe(true);
  });
});
