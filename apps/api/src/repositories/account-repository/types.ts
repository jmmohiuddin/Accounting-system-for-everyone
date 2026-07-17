import type { Account, AccountType, EquitySubtype } from '@prisma/client';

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

  /** Throws if missing -- reserved for fixed, seed-guaranteed lookups. Never
   * use for a caller-supplied code -- see findByCode. */
  getByCodeOrThrow(code: string): Promise<Account>;
  getByIdOrThrow(id: string): Promise<Account>;
  getFirstByFounderAndSubtypeOrThrow(
    founderId: string,
    equitySubtype: EquitySubtype,
  ): Promise<Account>;
}
