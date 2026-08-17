import type {
  AccountRole,
  AccountType,
  CashFlowClass,
  EquitySubtype,
  IncomeStatementClass,
  LiquidityClass,
} from '@prisma/client';

export interface AccountSummary {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  equitySubtype: EquitySubtype | null;
  founderId: string | null;
  archivedAt: Date | null;
  systemRole: AccountRole | null;
  liquidityClass: LiquidityClass | null;
  incomeStatementClass: IncomeStatementClass | null;
  cashFlowClass: CashFlowClass | null;
  parentAccountId: string | null;
  isContra: boolean;
  contraOfAccountId: string | null;
  isSystem: boolean;
}

export interface CreateAccountInput {
  /** Omit to have the next free code in this type's block assigned (FR-10),
   * so a user never has to know the numbering scheme to add an account. */
  code?: string;
  name: string;
  type: AccountType;
  liquidityClass?: LiquidityClass | null;
  incomeStatementClass?: IncomeStatementClass | null;
  cashFlowClass?: CashFlowClass | null;
  parentAccountId?: string | null;
  isContra?: boolean;
  contraOfAccountId?: string | null;
}

/** `type` is deliberately absent — see UpdateAccountData in the repository
 * for why changing it is not offered. */
export interface UpdateAccountInput {
  code?: string;
  name?: string;
  liquidityClass?: LiquidityClass | null;
  incomeStatementClass?: IncomeStatementClass | null;
  cashFlowClass?: CashFlowClass | null;
  parentAccountId?: string | null;
  isContra?: boolean;
  contraOfAccountId?: string | null;
}

/**
 * Full CRUD over the Chart of Accounts (FR-10…FR-15).
 *
 * This service was READ-ONLY and the chart was fixed at seed time — audit
 * finding AUD-26, stated plainly there: *"A business cannot add an account."*
 * For a product meant to serve any business that is disqualifying, and it is
 * the second half of what makes the semantic-role work (AC-039) worth
 * anything: roles let the engine stop caring about codes, and CRUD lets the
 * business actually change them.
 */
export interface ChartOfAccountsService {
  list(filter?: { type?: AccountType; includeArchived?: boolean }): Promise<AccountSummary[]>;
  getByCode(code: string): Promise<AccountSummary>;
  getById(id: string): Promise<AccountSummary>;

  /** True if the account exists, is not archived, and can receive a journal
   * line — the cheap pre-check a caller can use before attempting to post
   * (Journal Posting Service and the DB triggers remain authoritative). */
  isPostable(code: string): Promise<boolean>;

  create(input: CreateAccountInput): Promise<AccountSummary>;
  update(id: string, input: UpdateAccountInput): Promise<AccountSummary>;

  /**
   * Archive, blocked while the account carries a non-zero balance (FR-12).
   * The error names the balance, because "you can't do that" without saying
   * why or how much is exactly the dead end GAC-08 forbids.
   */
  archive(id: string): Promise<AccountSummary>;
  unarchive(id: string): Promise<AccountSummary>;

  /** The next free code in the block for this account type (FR-10). */
  suggestNextCode(type: AccountType): Promise<string>;
}
