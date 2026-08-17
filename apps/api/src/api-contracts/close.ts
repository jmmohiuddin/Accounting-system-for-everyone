import type {
  ChecklistItemStatus,
  ClosePeriodRun,
  CloseRunStatus,
  FiscalPeriod,
  FiscalPeriodStatus,
  FiscalPeriodType,
} from '@prisma/client';
import { toIsoString } from './common.js';
import { toJournalEntryDto, type JournalEntryDto } from './journal.js';
import type {
  ChecklistItemView,
  CloseRunWithChecklist,
  CloseVerificationResult,
  ClosingEntriesResult,
  PriorPeriodAdjustmentResult,
  ReopenPeriodResult,
  YearEndRollforwardResult,
} from '../services/close-service/types.js';

/**
 * Wire contracts for the Period Close engine (M15).
 *
 * The DTO interfaces are declared HERE rather than in `@nfos/shared`,
 * matching the convention every slice added since the shared package
 * settled: a contract moves into `@nfos/shared` when apps/web's SDK
 * actually consumes it, not before, so the shared package never
 * accumulates types nothing imports.
 *
 * Every monetary figure crosses as a fixed-2dp STRING (Architecture §31).
 * The close's verification result is already stringified by the service —
 * it is stored as JSONB on the close run, where a `Prisma.Decimal` would
 * have become a float — so this file passes those through unchanged rather
 * than re-formatting numbers it did not compute.
 */

export interface CloseChecklistItemDto {
  itemKey: string;
  label: string;
  sequence: number;
  status: ChecklistItemStatus;
  blockerReason: string | null;
  skipReason: string | null;
  completedAt: string | null;
  dependsOn: string[];
  userCompletable: boolean;
}

export interface FiscalPeriodDto {
  id: string;
  periodStart: string;
  periodEnd: string;
  periodType: FiscalPeriodType;
  /** Null for a period that was not created by `openFiscalYear` — see the
   * schema. A client wanting to show "Financial year 2026–27" must therefore
   * be able to show nothing at all rather than invent a year. */
  fiscalYear: number | null;
  status: FiscalPeriodStatus;
  closedAt: string | null;
  closedByFounderId: string | null;
  lockedAt: string | null;
  lockedByFounderId: string | null;
  /** FR-144, on the row rather than only in the audit chain: a period that
   * has been reopened says so, so a client never presents a reopened set of
   * figures as if it had been closed once and left alone. */
  reopenedAt: string | null;
  reopenReason: string | null;
}

export interface CloseVerificationCheckDto {
  id: string;
  name: string;
  passed: boolean;
  message: string;
}

export interface CloseVerificationResultDto {
  passed: boolean;
  checkedAt: string;
  netIncome: string;
  distributions: string;
  retainedEarningsChange: string;
  incomeSummaryBalance: string;
  checks: CloseVerificationCheckDto[];
}

export interface CloseRunDto {
  id: string;
  fiscalPeriodId: string;
  status: CloseRunStatus;
  startedAt: string;
  completedAt: string | null;
  startedByFounderId: string;
  verification: CloseVerificationResultDto | null;
}

export interface CloseRunWithChecklistDto {
  closeRun: CloseRunDto;
  fiscalPeriod: FiscalPeriodDto;
  checklist: CloseChecklistItemDto[];
}

export interface ClosingEntriesResultDto {
  closeRun: CloseRunDto;
  fiscalPeriod: FiscalPeriodDto;
  entries: JournalEntryDto[];
  netIncome: string;
  distributions: string;
  verification: CloseVerificationResultDto;
}

export interface ReopenPeriodResultDto {
  fiscalPeriod: FiscalPeriodDto;
  closeRun: CloseRunDto;
  reversalEntries: JournalEntryDto[];
  reason: string;
}

export function toFiscalPeriodDto(period: FiscalPeriod): FiscalPeriodDto {
  return {
    id: period.id,
    periodStart: toIsoString(period.periodStart),
    periodEnd: toIsoString(period.periodEnd),
    periodType: period.periodType,
    fiscalYear: period.fiscalYear,
    status: period.status,
    closedAt: period.closedAt ? toIsoString(period.closedAt) : null,
    closedByFounderId: period.closedByFounderId,
    lockedAt: period.lockedAt ? toIsoString(period.lockedAt) : null,
    lockedByFounderId: period.lockedByFounderId,
    reopenedAt: period.reopenedAt ? toIsoString(period.reopenedAt) : null,
    reopenReason: period.reopenReason,
  };
}

/**
 * FR-146. Every figure is a fixed-2dp string (Architecture §31), and the two
 * pairs are the point of the DTO: a client can put the closing figure and the
 * opening figure next to each other and see that they are the same number,
 * which is what "rolled forward" means when nothing was posted.
 */
export interface YearEndCarryForwardDto {
  closingRetainedEarnings: string;
  openingRetainedEarnings: string;
  closingEquity: string;
  openingEquity: string;
}

export interface YearEndRollforwardResultDto {
  fiscalYear: number;
  nextFiscalYear: number;
  finalPeriod: FiscalPeriodDto;
  /** The new year's grid. Empty when the year was already open — the
   * rollforward is idempotent, not an error, in that case. */
  openedPeriods: FiscalPeriodDto[];
  carryForward: YearEndCarryForwardDto;
  /** Always empty, and present ON PURPOSE. Year-end posts NO journal entry:
   * retained earnings is a permanent account and the closing entries have
   * already moved this year's result into it, so an "opening entry" would
   * double it. An always-empty array states that on the wire, where a missing
   * field would leave a client free to assume entries exist and go looking. */
  entriesPosted: JournalEntryDto[];
}

export interface PriorPeriodAdjustmentResultDto {
  entry: JournalEntryDto;
  /** The sealed period the correction relates to — unchanged by it. */
  priorPeriod: FiscalPeriodDto;
  /** The open period it actually landed in. */
  postedInPeriod: FiscalPeriodDto;
}

export function toYearEndRollforwardResultDto(
  result: YearEndRollforwardResult,
): YearEndRollforwardResultDto {
  return {
    fiscalYear: result.fiscalYear,
    nextFiscalYear: result.nextFiscalYear,
    finalPeriod: toFiscalPeriodDto(result.finalPeriod),
    openedPeriods: result.openedPeriods.map(toFiscalPeriodDto),
    carryForward: {
      closingRetainedEarnings: result.carryForward.closingRetainedEarnings.toFixed(2),
      openingRetainedEarnings: result.carryForward.openingRetainedEarnings.toFixed(2),
      closingEquity: result.carryForward.closingEquity.toFixed(2),
      openingEquity: result.carryForward.openingEquity.toFixed(2),
    },
    entriesPosted: [],
  };
}

export function toPriorPeriodAdjustmentResultDto(
  result: PriorPeriodAdjustmentResult,
): PriorPeriodAdjustmentResultDto {
  return {
    entry: toJournalEntryDto(result.entry),
    priorPeriod: toFiscalPeriodDto(result.priorPeriod),
    postedInPeriod: toFiscalPeriodDto(result.postedInPeriod),
  };
}

export function toCloseChecklistItemDto(item: ChecklistItemView): CloseChecklistItemDto {
  return {
    itemKey: item.itemKey,
    label: item.label,
    sequence: item.sequence,
    status: item.status,
    blockerReason: item.blockerReason,
    skipReason: item.skipReason,
    completedAt: item.completedAt ? toIsoString(item.completedAt) : null,
    dependsOn: item.dependsOn,
    userCompletable: item.userCompletable,
  };
}

/** The stored `verificationResult` is JSONB, so it arrives back from Prisma
 * as `JsonValue`. It is only ever written by this codebase, in exactly the
 * `CloseVerificationResult` shape — but a row written by an older build (or
 * by hand) must not crash a read, so the shape is checked rather than
 * asserted, and anything unrecognised surfaces as `null`. */
function toVerificationDto(value: unknown): CloseVerificationResultDto | null {
  if (!value || typeof value !== 'object') return null;
  const result = value as Partial<CloseVerificationResult>;
  if (typeof result.passed !== 'boolean' || !Array.isArray(result.checks)) return null;
  return {
    passed: result.passed,
    checkedAt: result.checkedAt ?? '',
    netIncome: result.netIncome ?? '0.00',
    distributions: result.distributions ?? '0.00',
    retainedEarningsChange: result.retainedEarningsChange ?? '0.00',
    incomeSummaryBalance: result.incomeSummaryBalance ?? '0.00',
    checks: result.checks.map((check) => ({
      id: check.id,
      name: check.name,
      passed: check.passed,
      message: check.message,
    })),
  };
}

export function toCloseRunDto(run: ClosePeriodRun): CloseRunDto {
  return {
    id: run.id,
    fiscalPeriodId: run.fiscalPeriodId,
    status: run.status,
    startedAt: toIsoString(run.startedAt),
    completedAt: run.completedAt ? toIsoString(run.completedAt) : null,
    startedByFounderId: run.startedByFounderId,
    verification: toVerificationDto(run.verificationResult),
  };
}

export function toCloseVerificationResultDto(
  verification: CloseVerificationResult,
): CloseVerificationResultDto {
  return {
    passed: verification.passed,
    checkedAt: verification.checkedAt,
    netIncome: verification.netIncome,
    distributions: verification.distributions,
    retainedEarningsChange: verification.retainedEarningsChange,
    incomeSummaryBalance: verification.incomeSummaryBalance,
    checks: verification.checks.map((check) => ({
      id: check.id,
      name: check.name,
      passed: check.passed,
      message: check.message,
    })),
  };
}

export function toCloseRunWithChecklistDto(
  result: CloseRunWithChecklist,
): CloseRunWithChecklistDto {
  return {
    closeRun: toCloseRunDto(result.closeRun),
    fiscalPeriod: toFiscalPeriodDto(result.fiscalPeriod),
    checklist: result.checklist.map(toCloseChecklistItemDto),
  };
}

export function toClosingEntriesResultDto(result: ClosingEntriesResult): ClosingEntriesResultDto {
  return {
    closeRun: toCloseRunDto(result.closeRun),
    fiscalPeriod: toFiscalPeriodDto(result.fiscalPeriod),
    entries: result.entries.map(toJournalEntryDto),
    // Surfaced at the top level as well as inside `verification` because
    // these two are the figures the close is ABOUT — a client should not
    // have to dig through a check list to show the user what was closed.
    netIncome: result.plan.netIncome.toFixed(2),
    distributions: result.plan.totalDistributions.toFixed(2),
    verification: toCloseVerificationResultDto(result.verification),
  };
}

export function toReopenPeriodResultDto(result: ReopenPeriodResult): ReopenPeriodResultDto {
  return {
    fiscalPeriod: toFiscalPeriodDto(result.fiscalPeriod),
    closeRun: toCloseRunDto(result.closeRun),
    reversalEntries: result.reversalEntries.map(toJournalEntryDto),
    reason: result.reason,
  };
}
