import type { Account, AccountRole } from '@prisma/client';

/**
 * The single way any engine finds an account it needs (AC-039, TR-COA-01).
 *
 * The rule this exists to enforce: **no engine, service or posting rule may
 * reference an account by code or by name.** A business must be able to
 * rename and renumber its entire chart with zero engine impact, and that is
 * only true if nothing in the engine knows a code.
 *
 * What it replaces: fourteen hard-coded four-digit string literals across
 * eight services — `'6900'`, `'2300'`, `'3900'`, `'3300'`, `'2500'`,
 * `'7200'`, `'7100'`, `'6800'`, `'1500'`, `'4100'`, `'1100'`, `'1120'`,
 * `'1150'` — recorded as AUD-27. Each of those pinned the engine to one
 * specific company's chart of accounts.
 */
export interface AccountResolver {
  /**
   * Resolve a business-wide role. Throws `AccountRoleNotBoundError` if no
   * account carries it.
   *
   * Throwing rather than returning null is deliberate: an engine asking for
   * ACCOUNTS_PAYABLE has no sensible fallback, and a null that flows onward
   * becomes a null accountId on a journal line — an integrity failure
   * discovered far from its cause. TR-COA-02 makes this a startup-time
   * concern instead, via `verifyRolesBound`.
   */
  resolve(role: AccountRole): Promise<Account>;

  /**
   * Resolve a PER-OWNER role (OWNER_CAPITAL, OWNER_DRAWINGS), which exists
   * once per owner rather than once per business (TR-COA-03).
   */
  resolveForOwner(role: AccountRole, founderId: string): Promise<Account>;

  /**
   * Resolve a business-wide role, or `null` when nothing carries it.
   *
   * The deliberate exception to the paragraph above, and it needs a reason
   * every time it is used, because "returns null" is exactly what that
   * paragraph rejects. The one shape that qualifies: a READ that is
   * summing a role's balance, where an unbound role and a zero balance are
   * the same true statement. The periodic COGS worksheet reads
   * PURCHASE_RETURNS this way — a business with no purchase-returns
   * account has recorded no purchase returns, so 0.00 is the honest term
   * to show, and throwing would refuse to produce a worksheet over an
   * absence that means zero.
   *
   * Never acceptable on a WRITE. A posting with nowhere to land is the
   * integrity failure `resolve` exists to make impossible.
   */
  tryResolve(role: AccountRole): Promise<Account | null>;

  /** Resolve several roles in one pass. Reports every missing role at once
   * rather than failing on the first — a half-configured chart should be
   * fixed in one edit, not discovered one exception at a time. */
  resolveMany(roles: AccountRole[]): Promise<Map<AccountRole, Account>>;

  /**
   * TR-COA-02: every role the running system depends on must resolve.
   * Checked at startup, so a chart missing a role is a boot-time failure
   * naming the role — not a 500 the first time a user happens to record the
   * action that needs it.
   */
  verifyRolesBound(roles: AccountRole[]): Promise<RoleCoverageReport>;
}

export interface RoleCoverageReport {
  ok: boolean;
  missing: AccountRole[];
  bound: { role: AccountRole; code: string; name: string }[];
}
