import type {
  Account,
  AccountRole,
  AccountType,
  CashFlowClass,
  EquitySubtype,
  IncomeStatementClass,
  LiquidityClass,
} from '@prisma/client';

/** Everything a founder may set when creating an account (FR-10). Notably
 * ABSENT: `systemRole`. A role is a BINDING between the engine and an
 * account, not a user-editable property — letting a user point
 * ACCOUNTS_RECEIVABLE at an arbitrary account would silently redirect every
 * AR posting in the system. Roles are set by migration and seed only. */
export interface CreateAccountData {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  liquidityClass?: LiquidityClass | null;
  incomeStatementClass?: IncomeStatementClass | null;
  cashFlowClass?: CashFlowClass | null;
  parentAccountId?: string | null;
  isContra?: boolean;
  contraOfAccountId?: string | null;
}

/** `type` is deliberately absent: changing an account's type flips its
 * normal balance, which would silently restate the sign of every figure
 * ever derived from it. Retire the account and create a new one instead. */
export interface UpdateAccountData {
  code?: string;
  name?: string;
  liquidityClass?: LiquidityClass | null;
  incomeStatementClass?: IncomeStatementClass | null;
  cashFlowClass?: CashFlowClass | null;
  parentAccountId?: string | null;
  isContra?: boolean;
  contraOfAccountId?: string | null;
}

export interface AccountListFilter {
  type?: AccountType;
  /** Defaults to false -- archived accounts excluded unless explicitly requested. */
  includeArchived?: boolean;
}

/**
 * Persistence for the Chart of Accounts aggregate. Contains no notion of
 * "is this account allowed to receive a REVENUE posting" or any other
 * accounting rule -- those checks (Equity Change Rule, expected-type
 * validation) stay in the Service Layer and the database triggers.
 *
 * Two lookup styles, matching the pre-existing, deliberate distinction in
 * the Service Layer (see resolveMoneyLocation's file comment): a
 * caller-supplied code/id is an ordinary failure mode (nullable methods,
 * caller decides how to report a miss); a fixed, seed-guaranteed code/id
 * (a system GL account, a founder's own equity account) failing to resolve
 * means the seed itself is broken and should fail loudly (OrThrow methods,
 * throwing the same way Prisma's own findXOrThrow would).
 */
export interface AccountRepository {
  findMany(filter?: AccountListFilter): Promise<Account[]>;
  findByCode(code: string): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  findFirstByFounderAndSubtype(
    founderId: string,
    equitySubtype: EquitySubtype,
  ): Promise<Account | null>;

  /**
   * Resolve by SEMANTIC ROLE (AC-039, TR-COA-01) -- the lookup every engine
   * should use. `founderId` is required for the per-owner roles
   * (OWNER_CAPITAL, OWNER_DRAWINGS) and must be omitted for business-wide
   * roles; the two partial unique indexes in the semantic_account_roles
   * migration are what make each of those a single-row lookup.
   *
   * Deliberately excludes archived accounts: an engine resolving a role must
   * never land on an account a user has retired.
   */
  findBySystemRole(role: AccountRole, founderId?: string): Promise<Account | null>;

  /** Every account carrying a systemRole, for the startup role-coverage
   * check (TR-COA-02). */
  findAllWithSystemRole(): Promise<Account[]>;

  /** Throws if missing -- reserved for fixed, seed-guaranteed lookups. Never
   * use for a caller-supplied code -- see findByCode.
   *
   * DEPRECATED for engine use (TR-COA-01, AUD-27): resolving a fixed account
   * by its four-digit code pins the engine to one company's chart. Use
   * findBySystemRole. Still correct for a genuinely code-addressed lookup,
   * such as an API route serving GET /accounts/:code. */
  getByCodeOrThrow(code: string): Promise<Account>;
  getByIdOrThrow(id: string): Promise<Account>;
  getFirstByFounderAndSubtypeOrThrow(
    founderId: string,
    equitySubtype: EquitySubtype,
  ): Promise<Account>;

  // ── Writes (FR-10, FR-12). The chart was read-only and fixed at seed
  //    time until this point, which is audit finding AUD-26: a business
  //    could not add an account. ─────────────────────────────────────────
  create(data: CreateAccountData): Promise<Account>;
  update(id: string, data: UpdateAccountData): Promise<Account>;
  /** Soft delete (`archivedAt`), never a hard delete — nothing in this
   * system is ever destroyed (AC-065). */
  archive(id: string): Promise<Account>;
  unarchive(id: string): Promise<Account>;
  /** Direct children, for the hierarchy rules and rollup (AC-027, FR-11). */
  findChildren(parentAccountId: string): Promise<Account[]>;
}
