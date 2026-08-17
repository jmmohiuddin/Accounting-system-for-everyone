import {
  ChecklistItemStatus,
  CloseRunStatus,
  FiscalPeriodStatus,
  FiscalPeriodType,
  JournalEntryType,
} from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toCloseChecklistItemDto,
  toCloseRunDto,
  toCloseRunWithChecklistDto,
  toClosingEntriesResultDto,
  toFiscalPeriodDto,
  toPriorPeriodAdjustmentResultDto,
  toReopenPeriodResultDto,
  toYearEndRollforwardResultDto,
} from '../api-contracts/close.js';
import { closeService } from '../services/close-service/close.service.js';
import { JournalEntryDtoSchema, MoneyString, UuidString } from './shared-schemas.js';

/**
 * Period Close endpoints (PRD M15, TR §5.7). Controller responsibilities
 * only: authenticate, validate, call Close Service. Every RULE — what
 * blocks a step, what the four closing entries are, what post-close
 * verification asserts, when a lock is allowed — lives in the service, and
 * the period lock itself lives in Trigger 10. This file never touches the
 * ledger, the fiscal_periods table, or the close tables directly.
 *
 * Authorization is `requireFounder` throughout, including on lock and
 * reopen. FR-144 asks for "a privileged role" — N-FOS has exactly two
 * founders with identical, full access (SEC-01) and deliberately no role
 * hierarchy, so being a founder IS the privileged role here. What FR-144's
 * other two requirements need is enforced for real: a reason is mandatory
 * (the service rejects an empty one) and the action is recorded in the
 * audit trail (the `close.periodReopened` event is chained).
 *
 * Response schemas are declared here rather than in shared-schemas.ts for
 * the same reason api-contracts/close.ts declares its own DTOs: they move
 * to the shared file when a second module needs them.
 */

const FiscalPeriodDtoSchema = z.object({
  id: UuidString,
  periodStart: z.string(),
  periodEnd: z.string(),
  periodType: z.nativeEnum(FiscalPeriodType),
  fiscalYear: z.number().int().nullable(),
  status: z.nativeEnum(FiscalPeriodStatus),
  closedAt: z.string().nullable(),
  closedByFounderId: UuidString.nullable(),
  lockedAt: z.string().nullable(),
  lockedByFounderId: UuidString.nullable(),
  reopenedAt: z.string().nullable(),
  reopenReason: z.string().nullable(),
});

const YearEndRollforwardResultDtoSchema = z.object({
  fiscalYear: z.number().int(),
  nextFiscalYear: z.number().int(),
  finalPeriod: FiscalPeriodDtoSchema,
  openedPeriods: z.array(FiscalPeriodDtoSchema),
  carryForward: z.object({
    closingRetainedEarnings: MoneyString,
    openingRetainedEarnings: MoneyString,
    closingEquity: MoneyString,
    openingEquity: MoneyString,
  }),
  entriesPosted: z.array(JournalEntryDtoSchema),
});

const PriorPeriodAdjustmentResultDtoSchema = z.object({
  entry: JournalEntryDtoSchema,
  priorPeriod: FiscalPeriodDtoSchema,
  postedInPeriod: FiscalPeriodDtoSchema,
});

/** `YYYY-MM-DD`, parsed as UTC midnight to match the `@db.Date` columns —
 * the same convention adjustment.routes.ts uses, and for the same reason:
 * a local-time parse moves a date across a period boundary for anyone not
 * on UTC. */
const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CloseChecklistItemDtoSchema = z.object({
  itemKey: z.string(),
  label: z.string(),
  sequence: z.number().int(),
  status: z.nativeEnum(ChecklistItemStatus),
  blockerReason: z.string().nullable(),
  skipReason: z.string().nullable(),
  completedAt: z.string().nullable(),
  dependsOn: z.array(z.string()),
  userCompletable: z.boolean(),
});

const CloseVerificationResultDtoSchema = z.object({
  passed: z.boolean(),
  checkedAt: z.string(),
  netIncome: MoneyString,
  distributions: MoneyString,
  retainedEarningsChange: MoneyString,
  incomeSummaryBalance: MoneyString,
  checks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      passed: z.boolean(),
      message: z.string(),
    }),
  ),
});

const CloseRunDtoSchema = z.object({
  id: UuidString,
  fiscalPeriodId: UuidString,
  status: z.nativeEnum(CloseRunStatus),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  startedByFounderId: UuidString,
  verification: CloseVerificationResultDtoSchema.nullable(),
});

const CloseRunWithChecklistDtoSchema = z.object({
  closeRun: CloseRunDtoSchema,
  fiscalPeriod: FiscalPeriodDtoSchema,
  checklist: z.array(CloseChecklistItemDtoSchema),
});

const ClosingEntriesResultDtoSchema = z.object({
  closeRun: CloseRunDtoSchema,
  fiscalPeriod: FiscalPeriodDtoSchema,
  entries: z.array(JournalEntryDtoSchema),
  netIncome: MoneyString,
  distributions: MoneyString,
  verification: CloseVerificationResultDtoSchema,
});

const ReopenPeriodResultDtoSchema = z.object({
  fiscalPeriod: FiscalPeriodDtoSchema,
  closeRun: CloseRunDtoSchema,
  reversalEntries: z.array(JournalEntryDtoSchema),
  reason: z.string(),
});

const PeriodParams = z.object({ periodId: UuidString });
const ChecklistItemParams = z.object({ periodId: UuidString, itemKey: z.string().min(1) });

export default async function closeRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /**
   * Every other endpoint here is `/close/periods/:periodId/...`, so without
   * these two nothing on the wire tells a client which period ids exist —
   * the whole module was addressable only by a caller that already knew an
   * id. These are pure reads; the ordering rule (newest first) is the
   * service's, not the client's, because the client never re-sorts
   * financial data.
   *
   * Registered before the parameterised routes for readability only —
   * `UuidString` on `:periodId` already prevents `current` from matching it.
   */
  r.get(
    '/close/periods',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Every fiscal period, newest first — the period picker’s source',
        security: [{ bearerAuth: [] }],
        response: { 200: z.array(FiscalPeriodDtoSchema) },
      },
    },
    async () => {
      const periods = await closeService.listPeriods();
      return periods.map(toFiscalPeriodDto);
    },
  );

  r.get(
    '/close/periods/current',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'The period containing today, or null between fiscal years',
        security: [{ bearerAuth: [] }],
        response: { 200: FiscalPeriodDtoSchema.nullable() },
      },
    },
    async () => {
      const period = await closeService.currentPeriod();
      // Null, not 404. A business between fiscal years genuinely has no
      // current period — that is an ordinary state of the world, not a
      // missing resource, and the service returns null rather than
      // throwing for the same reason. A 404 here would make "you have no
      // open period right now" indistinguishable from "that endpoint does
      // not exist", which is exactly the distinction the screen needs.
      return period ? toFiscalPeriodDto(period) : null;
    },
  );

  /**
   * FR-01 / FR-146 — open a financial year.
   *
   * `POST /close/periods` rather than `/close/fiscal-years`: this creates
   * fiscal periods, and the collection it adds to is the one `GET
   * /close/periods` returns. The body names a YEAR because a period is never
   * created alone — the response is the whole grid, which is also why it is
   * an array and not one object.
   */
  r.post(
    '/close/periods',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Open a financial year — generates its whole period grid at once (FR-01)',
        security: [{ bearerAuth: [] }],
        body: z.object({
          // Bounded so a typo ("20026") cannot generate a grid a century
          // away that then sits in the period picker forever. Wide enough to
          // backfill history, which is the only other legitimate use.
          fiscalYear: z.number().int().min(2000).max(2200),
          periodType: z.nativeEnum(FiscalPeriodType).optional(),
        }),
        response: { 201: z.array(FiscalPeriodDtoSchema) },
      },
    },
    async (request, reply) => {
      const periods = await closeService.openFiscalYear(request.body, request.user.founderId);
      return reply.status(201).send(periods.map(toFiscalPeriodDto));
    },
  );

  /**
   * FR-145 — a correction to a period that can no longer be posted into.
   *
   * Filed under `/close` and not `/adjustments` (which is where Document 4's
   * traceability row 188 sketched it) because every rule it enforces is a
   * PERIOD rule: which period is sealed, which period is current, and that
   * the two must not be the same one. Those live in Close Service; the
   * Adjustment Engine, whose entries schedule prepaid releases and deferred
   * recognition, has no notion of a closed period at all.
   *
   * At least two lines, because a one-line entry cannot balance — Trigger 1
   * would reject it after the round trip, and refusing it in the schema says
   * so before anything is attempted.
   */
  r.post(
    '/close/prior-period-adjustments',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary:
          'Post a correction for a closed period into the current open one, cross-referenced ' +
          'to the period it relates to (FR-145)',
        security: [{ bearerAuth: [] }],
        body: z.object({
          priorFiscalPeriodId: UuidString,
          entryDate: DateOnly.optional(),
          entryType: z.nativeEnum(JournalEntryType).optional(),
          reason: z.string().min(1),
          lines: z
            .array(
              z.object({
                accountId: UuidString,
                debit: MoneyString.optional(),
                credit: MoneyString.optional(),
                moneyAccountId: UuidString.optional(),
                founderId: UuidString.optional(),
              }),
            )
            .min(2),
        }),
        response: { 201: PriorPeriodAdjustmentResultDtoSchema },
      },
    },
    async (request, reply) => {
      const { entryDate, ...rest } = request.body;
      const result = await closeService.postPriorPeriodAdjustment(
        { ...rest, ...(entryDate ? { entryDate: toUtcDate(entryDate) } : {}) },
        request.user.founderId,
      );
      return reply.status(201).send(toPriorPeriodAdjustmentResultDto(result));
    },
  );

  r.post(
    '/close/periods/:periodId/start',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Start closing a fiscal period — creates the close run and seeds its checklist',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        response: { 201: CloseRunWithChecklistDtoSchema },
      },
    },
    async (request, reply) => {
      const result = await closeService.startClose(request.params.periodId, request.user.founderId);
      return reply.status(201).send(toCloseRunWithChecklistDto(result));
    },
  );

  r.get(
    '/close/periods/:periodId/checklist',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'The dependency-ordered close checklist, with named blockers (FR-140)',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        response: { 200: z.array(CloseChecklistItemDtoSchema) },
      },
    },
    async (request) => {
      const checklist = await closeService.getChecklist(request.params.periodId);
      return checklist.map(toCloseChecklistItemDto);
    },
  );

  r.post(
    '/close/periods/:periodId/checklist/:itemKey/complete',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Mark a review step reviewed — refused, with the reason, while it is blocked',
        security: [{ bearerAuth: [] }],
        params: ChecklistItemParams,
        response: { 200: z.array(CloseChecklistItemDtoSchema) },
      },
    },
    async (request) => {
      const checklist = await closeService.completeChecklistItem(
        request.params.periodId,
        request.params.itemKey,
        request.user.founderId,
      );
      return checklist.map(toCloseChecklistItemDto);
    },
  );

  r.post(
    '/close/periods/:periodId/checklist/:itemKey/skip',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Skip a review step, with a mandatory reason',
        security: [{ bearerAuth: [] }],
        params: ChecklistItemParams,
        body: z.object({ reason: z.string().min(1) }),
        response: { 200: z.array(CloseChecklistItemDtoSchema) },
      },
    },
    async (request) => {
      const checklist = await closeService.skipChecklistItem(
        request.params.periodId,
        request.params.itemKey,
        request.user.founderId,
        request.body.reason,
      );
      return checklist.map(toCloseChecklistItemDto);
    },
  );

  r.post(
    '/close/periods/:periodId/closing-entries',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Post the four closing entries as one atomic set, then verify (FR-142, TR-CLO-01)',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        response: { 201: ClosingEntriesResultDtoSchema },
      },
    },
    async (request, reply) => {
      const result = await closeService.postClosingEntries(
        request.params.periodId,
        request.user.founderId,
      );
      return reply.status(201).send(toClosingEntriesResultDto(result));
    },
  );

  r.post(
    '/close/periods/:periodId/lock',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Lock the period — re-runs post-close verification as the gate (FR-143)',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        response: { 200: FiscalPeriodDtoSchema },
      },
    },
    async (request) => {
      return toFiscalPeriodDto(
        await closeService.lockPeriod(request.params.periodId, request.user.founderId),
      );
    },
  );

  /**
   * FR-146 — year-end.
   *
   * A SEPARATE endpoint rather than something the lock does on its own, and
   * that is a decision worth stating: locking the last period of a year would
   * otherwise silently create twelve rows the founder never asked for, as a
   * side effect of an action whose whole meaning is "seal this and change
   * nothing". Explicit here means the founder sees the carry-forward figures
   * and chooses to open the next year — and can run the ordinary close of a
   * final period without opening anything at all.
   *
   * 200, not 201: the resource this answers about is the year that just
   * ended. `openedPeriods` may legitimately be empty (the next year was
   * already open), so a 201 would be a lie in that case.
   */
  r.post(
    '/close/periods/:periodId/year-end',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary:
          'Year-end: report the retained earnings carried forward and open the next financial ' +
          'year. Posts nothing (FR-146)',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        response: { 200: YearEndRollforwardResultDtoSchema },
      },
    },
    async (request) => {
      return toYearEndRollforwardResultDto(
        await closeService.rollForwardYearEnd(request.params.periodId, request.user.founderId),
      );
    },
  );

  r.post(
    '/close/periods/:periodId/reopen',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary:
          'Reopen a closed period — reverses the closing entries as a linked set (TR-CLO-02)',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        body: z.object({ reason: z.string().min(1) }),
        response: { 200: ReopenPeriodResultDtoSchema },
      },
    },
    async (request) => {
      return toReopenPeriodResultDto(
        await closeService.reopenPeriod(
          request.params.periodId,
          request.user.founderId,
          request.body.reason,
        ),
      );
    },
  );

  r.get(
    '/close/periods/:periodId/runs',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['close'],
        summary: 'Every close attempt for this period, newest first, with its verification result',
        security: [{ bearerAuth: [] }],
        params: PeriodParams,
        response: { 200: z.array(CloseRunDtoSchema) },
      },
    },
    async (request) => {
      const runs = await closeService.listCloseRuns(request.params.periodId);
      return runs.map(toCloseRunDto);
    },
  );
}
