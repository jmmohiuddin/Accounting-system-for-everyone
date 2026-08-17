import type {
  AccountSummaryDto,
  AccountType,
  CashFlowClass,
  IncomeStatementClass,
  LiquidityClass,
} from '@nfos/shared';
import { request } from '../http.js';

export function listAccounts(type?: AccountType): Promise<AccountSummaryDto[]> {
  return request<AccountSummaryDto[]>('/accounts', { query: { type } });
}

export function getAccountByCode(code: string): Promise<AccountSummaryDto> {
  return request<AccountSummaryDto>(`/accounts/${code}`);
}

// ── Writes (FR-10, FR-12, FR-13, FR-14) ────────────────────────────────
//
// The Chart of Accounts was read-only in this client until now, matching a
// backend that was read-only until audit finding AUD-26 was closed. These
// four calls are the whole of `apps/api/src/routes/accounts.ts`'s write
// surface; nothing here validates, defaults or derives — the service owns
// every rule and every refusal message (F-11).

/** Statement placement and structure, shared by create and update.
 *
 * Every field is optional and every one is *nullable*: `null` means "clear
 * this", `undefined` means "leave it alone". The backend distinguishes the
 * two (`z...nullable().optional()`), so a form that always sent `null` for
 * an untouched field would silently wipe classifications it never showed. */
export interface AccountClassificationInput {
  liquidityClass?: LiquidityClass | null;
  incomeStatementClass?: IncomeStatementClass | null;
  cashFlowClass?: CashFlowClass | null;
  parentAccountId?: string | null;
  isContra?: boolean;
  contraOfAccountId?: string | null;
}

export interface CreateAccountInput extends AccountClassificationInput {
  /** Omit to have the backend assign the next free code in the type's
   * block. Never compute one here — see `suggestNextAccountCode`. */
  code?: string;
  name: string;
  type: AccountType;
}

/** `type` is deliberately absent: changing it flips the account's normal
 * balance and would restate the sign of every figure ever derived from it,
 * so the backend does not accept it either. */
export interface UpdateAccountInput extends AccountClassificationInput {
  code?: string;
  name?: string;
}

/**
 * The next free code in this type's block, from the server (FR-10).
 *
 * The stepping (by 10, within a per-type block, treating archived codes as
 * still taken) lives in `chartOfAccountsService.suggestNextCode`. A client
 * that reimplemented it would drift the moment a business renumbered its
 * chart, and would hand the user a code the very next request rejects.
 */
export function suggestNextAccountCode(type: AccountType): Promise<{ code: string }> {
  return request<{ code: string }>(`/accounts/next-code/${type}`);
}

export function createAccount(input: CreateAccountInput): Promise<AccountSummaryDto> {
  return request<AccountSummaryDto>('/accounts', { method: 'POST', body: input });
}

export function updateAccount(id: string, input: UpdateAccountInput): Promise<AccountSummaryDto> {
  return request<AccountSummaryDto>(`/accounts/${id}`, { method: 'PATCH', body: input });
}

/** Soft delete — nothing is destroyed (AC-065). Rejected with 409 while the
 * account holds a semantic role, carries a balance, or still has active
 * subaccounts; the rejection states which, and that message is what the UI
 * shows. */
export function archiveAccount(id: string): Promise<AccountSummaryDto> {
  return request<AccountSummaryDto>(`/accounts/${id}/archive`, { method: 'POST' });
}

export function unarchiveAccount(id: string): Promise<AccountSummaryDto> {
  return request<AccountSummaryDto>(`/accounts/${id}/unarchive`, { method: 'POST' });
}
