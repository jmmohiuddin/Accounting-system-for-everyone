import type { IsoDateString } from '../common.js';
import type {
  AccountRole,
  AccountType,
  CashFlowClass,
  EquitySubtype,
  IncomeStatementClass,
  LiquidityClass,
} from '../enums.js';

export interface AccountSummaryDto {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  equitySubtype: EquitySubtype | null;
  founderId: string | null;
  archivedAt: IsoDateString | null;

  /// The semantic role the engine resolves this account by (AC-039), or null
  /// for a user-facing category the engine never needs to find by itself.
  systemRole: AccountRole | null;
  /// Statement placement (FR-14), defaulted by type and overridable.
  liquidityClass: LiquidityClass | null;
  incomeStatementClass: IncomeStatementClass | null;
  cashFlowClass: CashFlowClass | null;
  parentAccountId: string | null;
  isContra: boolean;
  contraOfAccountId: string | null;
  /// A role-bound account the engine depends on. It may be renamed and
  /// renumbered freely, but never archived or deleted (FR-10, FR-12).
  isSystem: boolean;
  /// Derived from `type`, never stored (AC-029): ASSET and EXPENSE are
  /// debit-normal, everything else credit-normal. Sent so the client can
  /// label a balance without re-deriving the convention (principle A6).
  normalBalance: 'DEBIT' | 'CREDIT';
}
