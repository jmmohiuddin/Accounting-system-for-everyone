import type { Account, AccountRole } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import type { AccountResolver, RoleCoverageReport } from './types.js';

/**
 * Raised when an engine asks for a semantic role no account carries.
 *
 * 500, not 422: this is never the user's fault and never something they can
 * fix by changing their input. It means the chart of accounts is missing an
 * account the engine structurally depends on — a configuration defect. The
 * message names the role so the fix is obvious.
 */
export class AccountRoleNotBoundError extends AppError {
  constructor(roles: AccountRole[], founderId?: string) {
    const list = roles.join(', ');
    super({
      message:
        `No account is bound to the semantic role${roles.length > 1 ? 's' : ''} ${list}` +
        (founderId ? ` for owner ${founderId}` : '') +
        '. The chart of accounts is missing an account this operation depends on. ' +
        'Bind the role to an account rather than changing the operation.',
      statusCode: 500,
      code: 'ACCOUNT_ROLE_NOT_BOUND',
      details: { roles, founderId: founderId ?? null },
    });
  }
}

/**
 * Per-owner roles exist once per owner, not once per business (TR-COA-03).
 * Kept here as data so `resolve` can reject a per-owner role asked for
 * business-wide — a mistake that would otherwise silently return whichever
 * owner's account happened to have no founderId, which is none of them, and
 * surface as a confusing "role not bound".
 */
const PER_OWNER_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'OWNER_CAPITAL',
  'OWNER_DRAWINGS',
]);

export class AccountResolverImpl implements AccountResolver {
  constructor(private readonly accounts: AccountRepository = accountRepository) {}

  async resolve(role: AccountRole): Promise<Account> {
    if (PER_OWNER_ROLES.has(role)) {
      throw new AppError({
        // 500, so the user never reads this — the handler replaces it with
        // "Something went wrong." It is kept precise for the log line.
        message:
          `${role} belongs to one owner, so it cannot be looked up for the business as a ` +
          'whole. The caller must name the owner.',
        statusCode: 500,
        code: 'ACCOUNT_ROLE_SCOPE_MISMATCH',
        details: { role },
      });
    }
    const account = await this.accounts.findBySystemRole(role);
    if (!account) throw new AccountRoleNotBoundError([role]);
    return account;
  }

  async resolveForOwner(role: AccountRole, founderId: string): Promise<Account> {
    const account = await this.accounts.findBySystemRole(role, founderId);
    if (!account) throw new AccountRoleNotBoundError([role], founderId);
    return account;
  }

  async resolveMany(roles: AccountRole[]): Promise<Map<AccountRole, Account>> {
    const unique = [...new Set(roles)];
    const found = await Promise.all(unique.map((role) => this.resolve(role).catch(() => null)));

    const resolved = new Map<AccountRole, Account>();
    const missing: AccountRole[] = [];
    unique.forEach((role, i) => {
      const account = found[i];
      if (account) resolved.set(role, account);
      else missing.push(role);
    });

    // Report every missing role at once — see the interface doc comment.
    if (missing.length > 0) throw new AccountRoleNotBoundError(missing);
    return resolved;
  }

  async verifyRolesBound(roles: AccountRole[]): Promise<RoleCoverageReport> {
    const all = await this.accounts.findAllWithSystemRole();
    const boundRoles = new Set(all.map((a) => a.systemRole));

    const missing = [...new Set(roles)].filter((role) => !boundRoles.has(role));
    return {
      ok: missing.length === 0,
      missing,
      bound: all
        .filter((a) => a.systemRole !== null)
        .map((a) => ({ role: a.systemRole as AccountRole, code: a.code, name: a.name })),
    };
  }
}

export const accountResolver = new AccountResolverImpl();

/**
 * The roles this build's engines actually depend on — the input to the
 * TR-COA-02 startup check.
 *
 * Kept as an explicit list rather than derived, because "which roles does
 * the system need" is a statement about the code, and a derived answer would
 * only ever tell us which roles happen to be bound. Add a role here in the
 * same commit that adds the engine depending on it.
 */
export const REQUIRED_ACCOUNT_ROLES: AccountRole[] = [
  // Money-location GL accounts (money-location-gl.ts)
  'BANK',
  'MOBILE_WALLET',
  'CASH',
  // Money Deposit register (money-deposit.service.ts)
  'SALES_REVENUE',
  'OTHER_INCOME',
  'NOTES_PAYABLE',
  // Equity engine (equity-engine.service.ts)
  'INCOME_SUMMARY',
  'RETAINED_EARNINGS',
  // Asset register (asset-register.service.ts, financial-calculation.service.ts)
  'FIXED_ASSET',
  'GAIN_ON_DISPOSAL',
  'LOSS_ON_DISPOSAL',
  // Client Due VAT split (client-due.service.ts)
  'TAX_PAYABLE',
  // The accrual conversion (client-due.service.ts, vendor-due.service.ts).
  // These are now STRUCTURAL: an invoice cannot be issued without an
  // Accounts Receivable account and a bill cannot be recorded without an
  // Accounts Payable one, so the TR-COA-02 startup check must fail loudly
  // rather than let the first invoice of the day discover it.
  'ACCOUNTS_RECEIVABLE',
  'ACCOUNTS_PAYABLE',
  // Credit notes (client-due.service.ts) — one per CreditNoteKind.
  'BAD_DEBT_EXPENSE',
  'SALES_RETURNS',
  'SALES_DISCOUNTS',
  // Office Expense register (office-expense.service.ts)
  'OFFICE_EXPENSE',
  // Loan register (loan.service.ts). NOTES_PAYABLE is already listed above
  // for the Money Deposit register; these two are structural for the same
  // reason Accounts Receivable/Payable are — a loan cannot be drawn down
  // without somewhere for its interest to accrue, and all three accounts
  // are pinned onto the Loan row at drawdown, so a chart missing one must
  // fail at startup rather than halfway through a loan's life.
  'INTEREST_EXPENSE',
  'INTEREST_PAYABLE',
];

/**
 * Every role deliberately NOT in the list above, and why.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * `AccountRole` has far more members than any engine currently resolves,
 * and `resolve()` THROWS for a role with no account behind it. A role that
 * is in the enum, absent from `REQUIRED_ACCOUNT_ROLES`, and unbound in the
 * chart is therefore a latent throw that fires the day something first
 * calls it — not at startup, not in CI, but in front of whoever performed
 * the action.
 *
 * That is not hypothetical. `PURCHASE_RETURNS` and `PURCHASE_DISCOUNTS`
 * sat in this enum from the semantic-roles migration with no account bound
 * to either, and nothing noticed, because nothing called them. The vendor
 * credit note (FR-87) was the first caller and found them by throwing.
 *
 * So the enum is now covered exhaustively: a role is REQUIRED, or it is
 * here with a reason. The completeness test enumerates `AccountRole` from
 * the Prisma client — never from a literal, which is the thing that goes
 * stale — and fails on any member in neither list. Adding a role to the
 * schema now costs one line in one of the two, and the choice has to be
 * made rather than defaulted.
 */
export const DELIBERATELY_UNBOUND_ROLES: Partial<Record<AccountRole, string>> = {
  // Resolved per owner through `resolveForOwner`, never business-wide — so
  // a single bound account is exactly what these must NOT have.
  OWNER_CAPITAL: 'Per-owner; resolved by resolveForOwner, never business-wide.',
  OWNER_DRAWINGS: 'Per-owner; resolved by resolveForOwner, never business-wide.',

  // Phase 2 engines. Forward-design: the day an engine resolves one of
  // these, the role moves up into REQUIRED_ACCOUNT_ROLES in that commit.
  INVENTORY: 'Inventory engine is Phase 2 (M10). No caller.',
  COST_OF_GOODS_SOLD: 'COGS engine is Phase 2 (M11).',
  PURCHASES: 'Periodic COGS worksheet, Phase 2 (M11).',
  FREIGHT_IN: 'Periodic COGS worksheet, Phase 2 (M11).',
  INVENTORY_SHRINKAGE: 'Stock count, Phase 2 (M10).',
  ACCUMULATED_DEPRECIATION:
    'Depreciation is Phase 2 (M12). Asset disposal reads this balance per asset and short-circuits to zero while it is unbound — see accumulated-depreciation.ts.',
  DEPRECIATION_EXPENSE: 'Depreciation is Phase 2 (M12).',
  INTANGIBLE_ASSET: 'Intangibles are Phase 2 (M13).',
  ACCUMULATED_AMORTIZATION: 'Intangibles are Phase 2 (M13).',
  AMORTIZATION_EXPENSE: 'Intangibles are Phase 2 (M13).',

  // Bound and used, but reached through a path that does not resolve them
  // at startup — so an unbound one fails the action, not the boot.
  PREPAID_EXPENSE: 'Resolved per prepaid item by the adjustment engine.',
  UNEARNED_REVENUE: 'Resolved per deferred-revenue item by the adjustment engine.',
  ACCRUED_REVENUE: 'Resolved by the adjustment engine when an accrual is recorded.',
  ACCRUED_LIABILITY: 'Resolved by the adjustment engine when an accrual is recorded.',
  OPENING_BALANCE_SUSPENSE: 'Resolved by the opening-balance wizard only, on migration.',
  PURCHASE_RETURNS: 'Resolved by the vendor credit note (FR-87) at the point of issue.',
  PURCHASE_DISCOUNTS: 'Resolved by the vendor credit note (FR-87) at the point of issue.',
  INTEREST_INCOME: 'Resolved by the Money Deposit register when that reason is chosen.',
  TAX_RECEIVABLE: 'Input VAT is Phase 3 (M22). Nothing computes it.',
  DUE_FROM_OWNERS: 'No engine posts to it in this build.',
};
