import type { AdjustmentStatus } from './adjustments.js';
import { request } from '../http.js';

/**
 * The Loan register (FR-134, module M14) — the seven `/loans/*` endpoints
 * declared in `apps/api/src/routes/loan.routes.ts`.
 *
 * As in `close.ts` and `adjustments.ts`, these DTOs mirror
 * `apps/api/src/api-contracts/loan.ts`, whose header says outright that
 * they move into `packages/shared/src/dto/loan.ts` "in the commit that
 * first gives apps/web a loan screen". This is that screen's SDK; the move
 * itself is a later mechanical commit outside this workstream.
 *
 * A loan schedule row reuses `AdjustmentStatus` — the backend types it that
 * way too, because a scheduled interest accrual and a scheduled prepaid
 * release are the same three-state lifecycle.
 */

export interface LoanScheduleDto {
  id: string;
  loanId: string;
  periodNumber: number;
  dueDate: string;
  principalPortion: string;
  interestPortion: string;
  /** Principal still outstanding after this period's payment. */
  closingBalance: string;
  status: AdjustmentStatus;
  /** The interest accrual entry this period posted, once it has. */
  journalEntryId: string | null;
  postedAt: string | null;
}

export interface LoanDto {
  id: string;
  lenderName: string;
  principal: string;
  /**
   * Annual nominal rate as a decimal fraction at 6dp — `'0.120000'` is 12%
   * p.a. Deliberately NOT money: forcing it to 2dp would turn 12.5% into
   * 0.13 and put a 4% error on every interest figure derived from it. It
   * therefore never goes through `formatMoney`.
   */
  interestRate: string;
  startDate: string;
  termMonths: number;
  notesPayableAccountId: string;
  interestExpenseAccountId: string;
  interestPayableAccountId: string;
  drawdownJournalEntryId: string | null;
  createdByFounderId: string;
  archivedAt: string | null;
  createdAt: string;
}

export interface LoanWithScheduleDto extends LoanDto {
  schedule: LoanScheduleDto[];
}

/** F-42 / AC-154, at one reporting date. */
export interface LoanCurrentLongTermSplitDto {
  loanId: string;
  asOfDate: string;
  currentPortion: string;
  longTermPortion: string;
  /** `currentPortion + longTermPortion`, returned rather than left for the
   * caller to add up — the two halves summing exactly to the outstanding
   * principal is the guarantee this endpoint makes, and adding them here
   * would be the client computing a financial figure (A6). */
  outstandingPrincipal: string;
}

export interface LoanAccrualResultDto {
  accrued: LoanScheduleDto | null;
  remaining: number;
}

export interface LoanRepaymentResultDto {
  entryId: string;
  referenceNumber: string;
}

export interface CreateLoanInput {
  lenderName: string;
  principal: string;
  /** A decimal fraction, e.g. `'0.12'` for 12% p.a. A string, never a
   * number — a rate multiplies money, so it inherits money's no-float rule. */
  interestRate: string;
  startDate: string;
  termMonths: number;
  moneyAccountId: string;
}

export interface RecordRepaymentInput {
  principalAmount: string;
  interestAmount: string;
  moneyAccountId: string;
  entryDate?: string;
  note?: string;
}

export function createLoan(input: CreateLoanInput): Promise<LoanWithScheduleDto> {
  return request<LoanWithScheduleDto>('/loans', { method: 'POST', body: input });
}

export function listLoans(includeArchived?: boolean): Promise<LoanDto[]> {
  return request<LoanDto[]>('/loans', { query: { includeArchived } });
}

export function getLoan(id: string): Promise<LoanWithScheduleDto> {
  return request<LoanWithScheduleDto>(`/loans/${id}`);
}

export function getCurrentLongTermSplit(
  id: string,
  asOfDate: string,
): Promise<LoanCurrentLongTermSplitDto> {
  return request<LoanCurrentLongTermSplitDto>(`/loans/${id}/current-long-term-split`, {
    query: { asOfDate },
  });
}

export function accrueInterest(id: string, periodEnd: string): Promise<LoanAccrualResultDto> {
  return request<LoanAccrualResultDto>(`/loans/${id}/interest-accruals`, {
    method: 'POST',
    body: { periodEnd },
  });
}

export function recordRepayment(
  id: string,
  input: RecordRepaymentInput,
): Promise<LoanRepaymentResultDto> {
  return request<LoanRepaymentResultDto>(`/loans/${id}/repayments`, {
    method: 'POST',
    body: input,
  });
}

export function archiveLoan(id: string): Promise<void> {
  return request<void>(`/loans/${id}/archive`, { method: 'POST' });
}
