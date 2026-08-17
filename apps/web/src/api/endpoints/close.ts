import type { JournalEntryDto } from '@nfos/shared';
import { ApiError } from '../errors.js';
import { request } from '../http.js';

/**
 * Period Close (PRD M15, FR-140…FR-147) — the eight `/close/periods/*`
 * endpoints declared in `apps/api/src/routes/close.routes.ts`.
 *
 * ── Why the DTOs are declared here and not imported ─────────────────────
 *
 * The backend declares these shapes in `apps/api/src/api-contracts/close.ts`
 * rather than in `@nfos/shared`, and says why in that file's header: a
 * contract moves into the shared package "when apps/web's SDK actually
 * consumes it, not before". This file is that consumer, so these interfaces
 * are due to move — but `packages/shared` is outside this workstream's
 * change set, so they are mirrored here verbatim for now and the move is a
 * later, mechanical commit. They are copied field for field from
 * `api-contracts/close.ts`; anything that drifts is a bug in this file.
 *
 * Every monetary figure is a fixed-2dp STRING (Architecture §31, UI
 * principle A6). Nothing in this layer parses one into a number.
 */

export type FiscalPeriodStatus = 'OPEN' | 'CLOSING' | 'CLOSED' | 'LOCKED';
export type FiscalPeriodType = 'MONTH' | 'QUARTER' | 'YEAR';
export type ChecklistItemStatus = 'PENDING' | 'BLOCKED' | 'COMPLETE' | 'SKIPPED';
export type CloseRunStatus = 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';

export interface FiscalPeriodDto {
  id: string;
  periodStart: string;
  periodEnd: string;
  /** The granularity of the grid this period belongs to. A business closing
   * monthly has MONTH periods; the seeded statutory year is a YEAR. */
  periodType: FiscalPeriodType;
  /** The financial year, labelled by the calendar year it STARTS in — 2026
   * means 2026-07-01 to 2027-06-30. Null for a period that was not created by
   * "open a financial year", so a screen must be able to show nothing here
   * rather than invent a year. */
  fiscalYear: number | null;
  status: FiscalPeriodStatus;
  closedAt: string | null;
  closedByFounderId: string | null;
  lockedAt: string | null;
  lockedByFounderId: string | null;
  /** FR-144. Non-null exactly when this period has been reopened at least
   * once — which is worth showing, because figures behind a reopened period
   * were reported before they were changed. */
  reopenedAt: string | null;
  reopenReason: string | null;
}

/**
 * FR-146. The two pairs are the point: a screen puts the closing figure and
 * the opening figure side by side, and they are the SAME number, because
 * year-end posts nothing. Retained earnings is a permanent account — the
 * closing entries already moved the year's result into it, and an opening
 * entry would move the same money twice.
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
  /** The new year's grid. EMPTY when the year was already open — the
   * operation is idempotent, and an empty array is a success, not a failure. */
  openedPeriods: FiscalPeriodDto[];
  carryForward: YearEndCarryForwardDto;
  /** Always empty. See `YearEndCarryForwardDto` — the API sends the field
   * anyway so a client is never left to guess whether entries exist. */
  entriesPosted: JournalEntryDto[];
}

export interface PriorPeriodAdjustmentLineInput {
  accountId: string;
  /** Fixed-2dp strings, exactly one of the two per line. */
  debit?: string;
  credit?: string;
  moneyAccountId?: string;
  founderId?: string;
}

export interface PriorPeriodAdjustmentInput {
  priorFiscalPeriodId: string;
  /** `YYYY-MM-DD`. Defaults to today on the server. */
  entryDate?: string;
  reason: string;
  lines: PriorPeriodAdjustmentLineInput[];
}

export interface PriorPeriodAdjustmentResultDto {
  entry: JournalEntryDto;
  priorPeriod: FiscalPeriodDto;
  postedInPeriod: FiscalPeriodDto;
}

export interface CloseChecklistItemDto {
  itemKey: string;
  label: string;
  sequence: number;
  status: ChecklistItemStatus;
  /** FR-140: why this step cannot proceed, named in the user's language.
   * Non-null exactly when `status` is `BLOCKED` — the service computes it
   * live on every read and derives the status from it. */
  blockerReason: string | null;
  skipReason: string | null;
  completedAt: string | null;
  dependsOn: string[];
  /** False for the two steps the engine completes itself
   * (`POST_CLOSING_ENTRIES`, `LOCK_PERIOD`). */
  userCompletable: boolean;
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
  /** FR-147. Post-close verification runs INSIDE the posting transaction,
   * so a result that arrives here at all has already passed — a failure
   * rolls the four entries back and surfaces as an error response, never
   * as `passed: false` on a 201. */
  verification: CloseVerificationResultDto;
}

export interface ReopenPeriodResultDto {
  fiscalPeriod: FiscalPeriodDto;
  closeRun: CloseRunDto;
  reversalEntries: JournalEntryDto[];
  reason: string;
}

/**
 * ── Landing, not yet landed ────────────────────────────────────────────
 *
 * `GET /close/periods` (newest first) and `GET /close/periods/current` are
 * being added to `close.routes.ts`, backed by new `listPeriods()` /
 * `currentPeriod()` methods on the close service. They go through the
 * service rather than the repository because that route file's own header
 * forbids it from touching the `fiscal_periods` table directly — which is
 * also why they are not instant.
 *
 * Every close endpoint is keyed by a `periodId` and nothing else on the
 * wire says what those ids are, so until these land the module is
 * unreachable from the UI. Both are written against the agreed shape, so
 * the screen starts working the moment they arrive and fails honestly — a
 * rendered query error, never an invented list — until then.
 *
 * The list arrives newest-first and is rendered in that order. This app
 * does not re-sort what the API ordered.
 */
export function listFiscalPeriods(): Promise<FiscalPeriodDto[]> {
  return request<FiscalPeriodDto[]>('/close/periods');
}

/**
 * The period containing today, or a 404 when none covers it.
 *
 * A 404 here is an ANSWER, not a failure — "no fiscal period covers today"
 * is a real, reportable state of the books — so `useCurrentFiscalPeriod`
 * turns it into `null` data rather than an error state, and the screen
 * falls back to the first period in the list instead of showing a red box
 * about a question that was answered correctly.
 */
export function getCurrentFiscalPeriod(): Promise<FiscalPeriodDto> {
  return request<FiscalPeriodDto>('/close/periods/current');
}

/**
 * FR-01 / FR-146 — open a financial year, generating its whole period grid.
 *
 * Answers with the grid, so a caller never has to guess how many periods a
 * year has. `periodType` defaults to MONTH on the server, which is what a
 * business closing monthly needs.
 */
export function openFiscalYear(
  fiscalYear: number,
  periodType?: FiscalPeriodType,
): Promise<FiscalPeriodDto[]> {
  return request<FiscalPeriodDto[]>('/close/periods', {
    method: 'POST',
    body: { fiscalYear, ...(periodType ? { periodType } : {}) },
  });
}

/**
 * FR-146 — year-end. Reports the retained earnings carried forward and opens
 * the next financial year.
 *
 * Records NOTHING in the books. Separate from the lock on purpose: locking a
 * period means "seal this and change nothing", and quietly creating twelve
 * new periods as a side effect of it would be a surprise.
 */
export function rollForwardYearEnd(periodId: string): Promise<YearEndRollforwardResultDto> {
  return request<YearEndRollforwardResultDto>(`/close/periods/${periodId}/year-end`, {
    method: 'POST',
  });
}

/**
 * FR-145 — a correction for a period that can no longer be recorded into,
 * placed in the current open period and cross-referenced to the one it
 * relates to. The sealed period is never touched.
 */
export function postPriorPeriodAdjustment(
  input: PriorPeriodAdjustmentInput,
): Promise<PriorPeriodAdjustmentResultDto> {
  return request<PriorPeriodAdjustmentResultDto>('/close/prior-period-adjustments', {
    method: 'POST',
    body: input,
  });
}

export function startClose(periodId: string): Promise<CloseRunWithChecklistDto> {
  return request<CloseRunWithChecklistDto>(`/close/periods/${periodId}/start`, { method: 'POST' });
}

export function getChecklist(periodId: string): Promise<CloseChecklistItemDto[]> {
  return request<CloseChecklistItemDto[]>(`/close/periods/${periodId}/checklist`);
}

export function completeChecklistItem(
  periodId: string,
  itemKey: string,
): Promise<CloseChecklistItemDto[]> {
  return request<CloseChecklistItemDto[]>(
    `/close/periods/${periodId}/checklist/${itemKey}/complete`,
    { method: 'POST' },
  );
}

export function skipChecklistItem(
  periodId: string,
  itemKey: string,
  reason: string,
): Promise<CloseChecklistItemDto[]> {
  return request<CloseChecklistItemDto[]>(`/close/periods/${periodId}/checklist/${itemKey}/skip`, {
    method: 'POST',
    body: { reason },
  });
}

export function postClosingEntries(periodId: string): Promise<ClosingEntriesResultDto> {
  return request<ClosingEntriesResultDto>(`/close/periods/${periodId}/closing-entries`, {
    method: 'POST',
  });
}

export function lockPeriod(periodId: string): Promise<FiscalPeriodDto> {
  return request<FiscalPeriodDto>(`/close/periods/${periodId}/lock`, { method: 'POST' });
}

export function reopenPeriod(periodId: string, reason: string): Promise<ReopenPeriodResultDto> {
  return request<ReopenPeriodResultDto>(`/close/periods/${periodId}/reopen`, {
    method: 'POST',
    body: { reason },
  });
}

export function listCloseRuns(periodId: string): Promise<CloseRunDto[]> {
  return request<CloseRunDto[]>(`/close/periods/${periodId}/runs`);
}

/**
 * The verification result carried on a FAILED close, dug out of the error.
 *
 * TR-CLO-01 verification runs inside the posting transaction and again,
 * separately, at the lock. Both throw `IntegrityRuleViolationError` — a
 * 422 — and both attach `{ verification, rule: 'TR-CLO-01' }` as the
 * error's `details` (`close.service.ts:361-371` and `:452-462`). Nothing
 * is committed either time: the closing entries roll back, or the lock
 * simply does not happen.
 *
 * That `details` payload is the only place the individual checks survive a
 * failure. Without reading it a screen can show the flattened message
 * sentence and nothing else, which tells the user *that* something did not
 * add up and never *which of the three* — and the three are checked
 * separately precisely because they fail for different reasons and are
 * fixed in different places.
 *
 * `details` is `unknown` on the wire, so the shape is checked rather than
 * asserted. Anything unrecognised returns `null` and the caller falls back
 * to the message, which is always present.
 */
export function verificationFromError(error: unknown): CloseVerificationResultDto | null {
  if (!(error instanceof ApiError) || error.code !== 'INTEGRITY_RULE_VIOLATION') return null;
  const details = error.details;
  if (!details || typeof details !== 'object') return null;
  const verification = (details as { verification?: unknown }).verification;
  if (!verification || typeof verification !== 'object') return null;
  const candidate = verification as Partial<CloseVerificationResultDto>;
  if (typeof candidate.passed !== 'boolean' || !Array.isArray(candidate.checks)) return null;
  return {
    passed: candidate.passed,
    checkedAt: candidate.checkedAt ?? '',
    netIncome: candidate.netIncome ?? '0.00',
    distributions: candidate.distributions ?? '0.00',
    retainedEarningsChange: candidate.retainedEarningsChange ?? '0.00',
    incomeSummaryBalance: candidate.incomeSummaryBalance ?? '0.00',
    checks: candidate.checks.map((check) => ({
      id: check.id,
      name: check.name,
      passed: check.passed,
      message: check.message,
    })),
  };
}
