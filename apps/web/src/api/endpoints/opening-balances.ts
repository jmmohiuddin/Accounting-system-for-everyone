import type { MoneyString } from '@nfos/shared';
import { request } from '../http.js';

/**
 * The opening-balance wizard's SDK (FR-06, AC-189).
 *
 * A business migrating in does not start at zero — it starts with whatever
 * it already owns and owes. Without this, its first Balance Sheet is simply
 * wrong and every ratio derived from it is wrong with it.
 *
 * ── Why the shapes are declared here rather than imported ───────────────
 *
 * `apps/api/src/routes/opening-balances.ts` declares its request and
 * response schemas inline with Zod and there is no `packages/shared`
 * DTO for any of them, so there is nothing to import. These interfaces are
 * hand-kept against that route — the same arrangement `packages/shared`
 * already documents for the Prisma enum mirrors. Reported upstream as an
 * API gap; the fix is a shared DTO, not a second copy of the rules.
 */

export interface OpeningBalanceLineInput {
  accountId: string;
  /** Fixed-2dp string. Exactly one of `debit`/`credit` is sent per line —
   * the route refines on it, so sending both or neither is a 400. */
  debit?: MoneyString;
  credit?: MoneyString;
  /** Required when the account is a money-location account, so the
   * location's own live balance starts correct rather than merely the
   * account's. Without it the money location reads zero while the books
   * say otherwise. */
  moneyAccountId?: string;
}

export interface OpeningBalancePreviewDto {
  totalDebit: MoneyString;
  totalCredit: MoneyString;
  /** `totalDebit − totalCredit`, already signed and fixed to 2dp by the
   * backend. Never re-derived here (principle A6). */
  difference: string;
  balances: boolean;
  /** The amount and side that WOULD be written to the suspense account to
   * make the whole thing balance, or null when nothing is needed. */
  suspense: { side: 'DEBIT' | 'CREDIT'; amount: MoneyString } | null;
}

export interface OpeningBalanceResultDto extends OpeningBalancePreviewDto {
  journalEntryId: string;
  referenceNumber: string;
  /** Present only when the suspense account was used. A whole sentence, not
   * a number, because a bare figure in a clearing account tells the user
   * nothing about what they now have to do. Rendered verbatim. */
  unresolvedTask: string | null;
}

export interface OpeningBalanceSuspenseDto {
  balance: MoneyString;
  resolved: boolean;
}

/**
 * Pure — writes nothing (`preview()` on the service takes no database at
 * all). This is what lets the wizard show the user exactly what will happen
 * before anything happens, which for the one screen that carries a whole
 * prior history into the books is the difference between a migration and an
 * accident.
 */
export function previewOpeningBalances(
  lines: OpeningBalanceLineInput[],
): Promise<OpeningBalancePreviewDto> {
  return request<OpeningBalancePreviewDto>('/opening-balances/preview', {
    method: 'POST',
    body: { lines },
  });
}

/**
 * `asOfDate` is the day before the first period the business will keep its
 * records here — the balances are its position at the END of that day, and
 * the resulting entry is dated to it rather than to today.
 */
export function postOpeningBalances(input: {
  asOfDate: string;
  lines: OpeningBalanceLineInput[];
}): Promise<OpeningBalanceResultDto> {
  return request<OpeningBalanceResultDto>('/opening-balances', {
    method: 'POST',
    body: input,
  });
}

/** Non-zero means a set of starting balances was accepted with a difference
 * that still has to be explained. */
export function getOpeningBalanceSuspense(): Promise<OpeningBalanceSuspenseDto> {
  return request<OpeningBalanceSuspenseDto>('/opening-balances/suspense');
}
