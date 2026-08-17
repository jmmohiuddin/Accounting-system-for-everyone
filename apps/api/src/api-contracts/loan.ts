import type { Loan, LoanSchedule } from '@prisma/client';
import type { CurrentLongTermSplit } from '../services/loan-service/schedule.js';
import type { LoanWithSchedule } from '../services/loan-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

/**
 * Wire shapes for the Loan register (FR-134).
 *
 * Defined here rather than in `@nfos/shared` -- the exception to that
 * package's "every DTO shape exactly once" rule, and a temporary one: no
 * web client consumes the loan register yet, and the shared package is
 * outside this phase's change set. Move these interfaces to
 * `packages/shared/src/dto/loan.ts` unchanged in the commit that first
 * gives apps/web a loan screen; nothing else here has to change when that
 * happens, since the mappers below are backend-only either way (they
 * convert Prisma.Decimal and Date into the JSON-safe format the types
 * describe).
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
  status: LoanSchedule['status'];
  /** The interest accrual entry this period posted, once it has. */
  journalEntryId: string | null;
  postedAt: string | null;
}

export interface LoanDto {
  id: string;
  lenderName: string;
  principal: string;
  /** Annual nominal rate as a decimal fraction, 6dp -- '0.120000' is 12%
   * p.a. NOT run through `toMoneyString`: a rate is not money and forcing
   * it to 2dp would silently turn 12.5% into 0.13 (a 4% error on every
   * interest figure derived from it). */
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

/** AC-154 / F-42, at one reporting date. */
export interface LoanCurrentLongTermSplitDto {
  loanId: string;
  asOfDate: string;
  currentPortion: string;
  longTermPortion: string;
  /** currentPortion + longTermPortion. Returned rather than left for the
   * caller to add up, because the two halves summing exactly to the
   * outstanding principal is the guarantee this endpoint makes. */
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

export function toLoanScheduleDto(row: LoanSchedule): LoanScheduleDto {
  return {
    id: row.id,
    loanId: row.loanId,
    periodNumber: row.periodNumber,
    dueDate: toIsoString(row.dueDate),
    principalPortion: toMoneyString(row.principalPortion),
    interestPortion: toMoneyString(row.interestPortion),
    closingBalance: toMoneyString(row.closingBalance),
    status: row.status,
    journalEntryId: row.journalEntryId,
    postedAt: row.postedAt ? toIsoString(row.postedAt) : null,
  };
}

export function toLoanDto(loan: Loan): LoanDto {
  return {
    id: loan.id,
    lenderName: loan.lenderName,
    principal: toMoneyString(loan.principal),
    interestRate: loan.interestRate.toFixed(6),
    startDate: toIsoString(loan.startDate),
    termMonths: loan.termMonths,
    notesPayableAccountId: loan.notesPayableAccountId,
    interestExpenseAccountId: loan.interestExpenseAccountId,
    interestPayableAccountId: loan.interestPayableAccountId,
    drawdownJournalEntryId: loan.drawdownJournalEntryId,
    createdByFounderId: loan.createdByFounderId,
    archivedAt: loan.archivedAt ? toIsoString(loan.archivedAt) : null,
    createdAt: toIsoString(loan.createdAt),
  };
}

export function toLoanWithScheduleDto(result: LoanWithSchedule): LoanWithScheduleDto {
  return {
    ...toLoanDto(result.loan),
    schedule: result.schedule.map(toLoanScheduleDto),
  };
}

export function toLoanCurrentLongTermSplitDto(
  loanId: string,
  asOfDate: Date,
  split: CurrentLongTermSplit,
): LoanCurrentLongTermSplitDto {
  return {
    loanId,
    asOfDate: toIsoString(asOfDate),
    currentPortion: toMoneyString(split.currentPortion),
    longTermPortion: toMoneyString(split.longTermPortion),
    outstandingPrincipal: toMoneyString(split.currentPortion.plus(split.longTermPortion)),
  };
}
