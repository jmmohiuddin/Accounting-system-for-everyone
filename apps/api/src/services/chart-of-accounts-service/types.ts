import type { AccountType, EquitySubtype } from '@prisma/client';

export interface AccountSummary {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  equitySubtype: EquitySubtype | null;
  founderId: string | null;
  archivedAt: Date | null;
}

/**
 * Read-only. Phase 1A's Chart of Accounts is entirely seed-defined
 * (Architecture §2.4) — there is no founder-facing "create an account"
 * flow yet, so this service only looks accounts up, never creates them.
 */
export interface ChartOfAccountsService {
  list(filter?: { type?: AccountType }): Promise<AccountSummary[]>;
  getByCode(code: string): Promise<AccountSummary>;
  /** True if the account exists, is not archived, and can receive a
   * journal line — the cheap pre-check a caller can use before attempting
   * to post (Journal Posting Service / DB triggers remain authoritative). */
  isPostable(code: string): Promise<boolean>;
}
