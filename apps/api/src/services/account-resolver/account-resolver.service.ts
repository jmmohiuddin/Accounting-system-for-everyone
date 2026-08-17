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

  async tryResolve(role: AccountRole): Promise<Account | null> {
    if (PER_OWNER_ROLES.has(role)) {
      // Still a caller mistake rather than an absence, so it still throws.
      // `tryResolve` softens "no account carries this role", never "you
      // asked for a per-owner role without naming the owner".
      return this.resolve(role);
    }
    return this.accounts.findBySystemRole(role);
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
  // Depreciation (M12, depreciation-service) and intangibles (M13). All
  // five moved UP from DELIBERATELY_UNBOUND_ROLES in the commit that gave
  // them a caller, which is the discipline that list's own doc comment
  // asks for, stated there as a forward promise.
  //
  // Structural for the same reason the Loan register's three are: the
  // three accounts an asset posts through are RESOLVED AT ACQUISITION and
  // pinned onto the Asset row, so a chart missing one must fail at startup
  // rather than halfway through a twenty-year amortization.
  //
  // ACCUMULATED_DEPRECIATION is the one worth pausing on. It was unbound
  // on purpose, with `accumulated-depreciation.ts` short-circuiting to zero
  // so that disposal kept working on a chart that had never needed the
  // account. That short-circuit is still there and still correct — a chart
  // genuinely without the account has genuinely accumulated nothing — but
  // it is no longer the state a running system is in, because this list
  // now guarantees the account exists at boot.
  'ACCUMULATED_DEPRECIATION',
  'DEPRECIATION_EXPENSE',
  'INTANGIBLE_ASSET',
  'ACCUMULATED_AMORTIZATION',
  'AMORTIZATION_EXPENSE',
  // Inventory (M10, inventory-service) and cost of goods sold (M11). All
  // five moved UP from DELIBERATELY_UNBOUND_ROLES in the commit that gave
  // them a caller, honouring the same forward promise the five above did.
  //
  // Structural, each for its own reason rather than by association:
  //
  //   INVENTORY and COST_OF_GOODS_SOLD are RESOLVED AT PRODUCT CREATION
  //   and pinned onto the Product row, exactly as an Asset pins its three
  //   at acquisition. A chart missing either must fail at boot rather than
  //   on the first sale of the day.
  //
  //   PURCHASES and FREIGHT_IN are where every purchase and every delivery
  //   charge lands in PERIODIC mode. A business set to periodic cannot
  //   record one purchase without them, and the setting is a switch that
  //   can be flipped at any time — so "nobody is periodic today" is not a
  //   reason to let the accounts be missing.
  //
  //   INVENTORY_SHRINKAGE is where a stock count's shortage lands. It is
  //   the one of the five a business could in principle never touch (a
  //   count that finds exactly what the books say needs no entry), and it
  //   is still REQUIRED: the moment it IS needed, the founder is standing
  //   in front of a shelf holding a count they cannot record.
  //
  // PURCHASE_RETURNS and PURCHASE_DISCOUNTS are deliberately NOT here —
  // see their entries below.
  'INVENTORY',
  'COST_OF_GOODS_SOLD',
  'PURCHASES',
  'FREIGHT_IN',
  'INVENTORY_SHRINKAGE',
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

  // INVENTORY, COST_OF_GOODS_SOLD, PURCHASES, FREIGHT_IN and
  // INVENTORY_SHRINKAGE all lived here with "Phase 2 (M10/M11)" reasons.
  // M10 and M11 shipped, so they moved up into REQUIRED_ACCOUNT_ROLES
  // rather than having their reasons reworded — see there.
  //
  // ACCUMULATED_DEPRECIATION, DEPRECIATION_EXPENSE, INTANGIBLE_ASSET,
  // ACCUMULATED_AMORTIZATION and AMORTIZATION_EXPENSE all lived here with
  // "Phase 2 (M12/M13)" reasons. M12 and M13 shipped, so they moved up into
  // REQUIRED_ACCOUNT_ROLES rather than having their reasons reworded — see
  // there.

  // Bound and used, but reached through a path that does not resolve them
  // at startup — so an unbound one fails the action, not the boot.
  PREPAID_EXPENSE: 'Resolved per prepaid item by the adjustment engine.',
  UNEARNED_REVENUE: 'Resolved per deferred-revenue item by the adjustment engine.',
  ACCRUED_REVENUE: 'Resolved by the adjustment engine when an accrual is recorded.',
  ACCRUED_LIABILITY: 'Resolved by the adjustment engine when an accrual is recorded.',
  OPENING_BALANCE_SUSPENSE: 'Resolved by the opening-balance wizard only, on migration.',
  // Two callers now, both lazy, which is why these two stayed put while
  // the other five inventory roles moved up. The vendor credit note
  // resolves them at the point of issue; the periodic COGS worksheet
  // (M11) reads them only when they carry a balance, and a chart without
  // them reports the term as 0.00 rather than throwing — which is the
  // truthful answer, because a business with no account for purchase
  // returns has recorded no purchase returns.
  PURCHASE_RETURNS:
    'Resolved by the vendor credit note (FR-87) and the periodic worksheet, on use.',
  PURCHASE_DISCOUNTS:
    'Resolved by the vendor credit note (FR-87) and the periodic worksheet, on use.',
  INTEREST_INCOME: 'Resolved by the Money Deposit register when that reason is chosen.',
  TAX_RECEIVABLE: 'Input VAT is Phase 3 (M22). Nothing computes it.',
  DUE_FROM_OWNERS: 'No engine posts to it in this build.',
};
