import { Prisma, type Account } from '@prisma/client';
import { vi } from 'vitest';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { FounderRepository } from '../../../src/repositories/founder-repository/types.js';
import type { JournalLineRepository } from '../../../src/repositories/journal-line-repository/types.js';
import type { BalanceEngine } from '../../../src/services/balance-engine/types.js';
import type { StatementDataDeps } from '../../../src/services/report-service/statement-data.js';
import { makeAccount } from '../../helpers/account-fixture.js';
import { fakeAccountWrites } from '../../helpers/account-repository-fake.js';

/**
 * A chart of accounts and a set of balances, with no database behind them.
 *
 * The ratio suites need REAL statements — the ratios must be shown to read
 * the same `totalAssets` the Balance Sheet publishes, not a figure a test
 * fixture asserted into existence — but they do not need Postgres to get
 * them. The statement builders depend on four narrow interfaces, so faking
 * those four runs `buildBalanceSheet` and `buildIncomeStatement` in full,
 * contra netting and loan split and all, in milliseconds.
 */

export interface FakeAccountSpec {
  code: string;
  name: string;
  type: Account['type'];
  systemRole?: Account['systemRole'];
  liquidityClass?: Account['liquidityClass'];
  incomeStatementClass?: Account['incomeStatementClass'];
  /** Balance in the account's own normal direction at the OPENING date. */
  opening?: string;
  /** Balance in the account's own normal direction at the CLOSING date. */
  closing?: string;
  /** Movement over the reporting period, in the account's own normal
   * direction. Only the temporary accounts need one. */
  movement?: string;
}

export interface FakeLedger {
  deps: StatementDataDeps;
  accounts: Account[];
}

const ZERO = new Prisma.Decimal(0);

/**
 * `openingAsOf` is the instant before the period starts, and the split is
 * "at or before that instant is the opening column, anything later is the
 * closing one". Two dates is all these suites need, and a third would only
 * add a fixture nobody reads.
 */
export function makeFakeLedger(specs: FakeAccountSpec[], openingAsOf: Date): FakeLedger {
  const accounts = specs.map((spec) =>
    makeAccount({
      id: `acct-${spec.code}`,
      code: spec.code,
      name: spec.name,
      type: spec.type,
      systemRole: spec.systemRole ?? null,
      liquidityClass: spec.liquidityClass ?? null,
      incomeStatementClass: spec.incomeStatementClass ?? null,
    }),
  );
  const byId = new Map(specs.map((spec) => [`acct-${spec.code}`, spec]));

  const balanceOf = (accountId: string, asOf: Date | undefined): Prisma.Decimal => {
    const spec = byId.get(accountId);
    if (!spec) return ZERO;
    const opening = asOf !== undefined && asOf.getTime() <= openingAsOf.getTime();
    return new Prisma.Decimal((opening ? spec.opening : spec.closing) ?? '0');
  };

  const accountRepository: AccountRepository = {
    findMany: vi.fn(async () => accounts),
    findByCode: vi.fn(async (code: string) => accounts.find((a) => a.code === code) ?? null),
    findById: vi.fn(async (id: string) => accounts.find((a) => a.id === id) ?? null),
    findFirstByFounderAndSubtype: vi.fn(async () => null),
    findBySystemRole: vi.fn(async (role) => accounts.find((a) => a.systemRole === role) ?? null),
    findAllWithSystemRole: vi.fn(async () => accounts.filter((a) => a.systemRole !== null)),
    getByCodeOrThrow: vi.fn(async (code: string) => {
      const found = accounts.find((a) => a.code === code);
      if (!found) throw new Error(`No account ${code}`);
      return found;
    }),
    getByIdOrThrow: vi.fn(async (id: string) => {
      const found = accounts.find((a) => a.id === id);
      if (!found) throw new Error(`No account ${id}`);
      return found;
    }),
    getFirstByFounderAndSubtypeOrThrow: vi.fn(async () => {
      throw new Error('Not used by these suites');
    }),
    ...fakeAccountWrites(),
  };

  const balances: BalanceEngine = {
    getMoneyAccountBalance: vi.fn(async () => ZERO),
    getMoneyAccountBalanceAsOf: vi.fn(async () => ZERO),
    getAllMoneyAccountBalances: vi.fn(async () => []),
    // INV-10's tie-out is not what these suites are about; the sum of the
    // cash-role accounts keeps it honest without a money-location fixture.
    getTotalLiquidBalance: vi.fn(async (asOf?: Date) =>
      accounts
        .filter((a) => a.systemRole === 'CASH' || a.systemRole === 'BANK')
        .reduce<Prisma.Decimal>((sum, a) => sum.plus(balanceOf(a.id, asOf)), ZERO),
    ),
    getAccountBalance: vi.fn(async (accountId: string, asOf?: Date) => balanceOf(accountId, asOf)),
    getAccountMovementForPeriod: vi.fn(async (accountId: string) => {
      const spec = byId.get(accountId);
      return new Prisma.Decimal(spec?.movement ?? '0');
    }),
    getFounderEquity: vi.fn(async () => {
      throw new Error('Not used by these suites');
    }),
    getAllFounderEquity: vi.fn(async () => []),
    getTrialBalanceTotals: vi.fn(async () => ({
      totalDebit: ZERO,
      totalCredit: ZERO,
      balanced: true,
    })),
  };

  const founders: FounderRepository = {
    findAll: vi.fn(async () => []),
    findById: vi.fn(async () => null),
    findByName: vi.fn(async () => null),
    setPasswordHash: vi.fn(async () => undefined),
    setPendingMfaSecret: vi.fn(async () => undefined),
    enableMfa: vi.fn(async () => undefined),
    disableMfa: vi.fn(async () => undefined),
  };

  const journalLines: JournalLineRepository = {
    create: vi.fn(async () => {
      throw new Error('Not used by these suites');
    }),
    aggregateDebitCredit: vi.fn(async () => ({ debit: ZERO, credit: ZERO })),
    findManyWithEntryDate: vi.fn(async () => []),
  };

  return { deps: { accounts: accountRepository, founders, balances, journalLines }, accounts };
}
