import { AdjustmentItemType, AdjustmentStatus } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toAdjustingJournalEntryDto,
  toAdjustmentProposalDto,
  toAdjustmentScheduleDto,
  toDeferredRevenueItemDto,
  toDeferredRevenueItemWithScheduleDto,
  toPostedAdjustmentDto,
  toPrepaidItemDto,
  toPrepaidItemWithScheduleDto,
} from '../api-contracts/adjustment.js';
import { adjustmentService } from '../services/adjustment-service/adjustment.service.js';
import { UuidString } from './shared-schemas.js';

/**
 * Adjustment Engine endpoints (M14, FR-130..FR-136, AC-186). Controller
 * responsibilities only — every RULE (the posting directions, F-43/F-44's
 * division and where its rounding residual goes, the once-only posting
 * guard, what makes a proposal's explanation true) lives in
 * AdjustmentService.
 *
 * Note the shape of the two verbs: `GET /adjustments/proposals` computes
 * what is due and says what would be misstated without it; posting is a
 * SEPARATE, explicit `POST` against one schedule row. That separation is
 * TR-ADJ-01 itself — nothing posts without review — and it is why there is
 * no "post everything due" endpoint here.
 */

const MoneyString = z.string().regex(/^-?\d+\.\d{2}$/);
const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

/** `@db.Date` columns are UTC midnight throughout this module — see
 * schedule-planner.ts for why every date here is handled in UTC. */
function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const AdjustmentScheduleDtoSchema = z.object({
  id: UuidString,
  itemType: z.nativeEnum(AdjustmentItemType),
  itemId: UuidString,
  periodNumber: z.number().int(),
  periodStart: z.string(),
  periodEnd: z.string(),
  amount: MoneyString,
  status: z.nativeEnum(AdjustmentStatus),
  journalEntryId: UuidString.nullable(),
  postedAt: z.string().nullable(),
  createdAt: z.string(),
});

const PrepaidItemDtoSchema = z.object({
  id: UuidString,
  description: z.string(),
  totalAmount: MoneyString,
  coverageStart: z.string(),
  coverageEnd: z.string(),
  periodCount: z.number().int(),
  prepaidAccountId: UuidString,
  expenseAccountId: UuidString,
  sourceJournalEntryId: UuidString.nullable(),
  createdByFounderId: UuidString,
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
});

const DeferredRevenueItemDtoSchema = z.object({
  id: UuidString,
  description: z.string(),
  totalAmount: MoneyString,
  coverageStart: z.string(),
  coverageEnd: z.string(),
  periodCount: z.number().int(),
  deferredAccountId: UuidString,
  revenueAccountId: UuidString,
  clientId: UuidString.nullable(),
  sourceJournalEntryId: UuidString.nullable(),
  createdByFounderId: UuidString,
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
});

const ProposedEntryLineDtoSchema = z.object({
  accountId: UuidString,
  accountCode: z.string(),
  accountName: z.string(),
  amount: MoneyString,
});

const AdjustmentProposalDtoSchema = z.object({
  scheduleId: UuidString,
  itemType: z.nativeEnum(AdjustmentItemType),
  itemId: UuidString,
  description: z.string(),
  periodNumber: z.number().int(),
  periodStart: z.string(),
  periodEnd: z.string(),
  amount: MoneyString,
  debit: ProposedEntryLineDtoSchema,
  credit: ProposedEntryLineDtoSchema,
  explanation: z.string(),
});

const PostedAdjustmentDtoSchema = z.object({
  schedule: AdjustmentScheduleDtoSchema,
  journalEntryId: UuidString,
  referenceNumber: z.string(),
  alreadyPosted: z.boolean(),
});

const AdjustingJournalEntryDtoSchema = z.object({
  journalEntryId: UuidString,
  referenceNumber: z.string(),
  entryDate: z.string(),
  isAdjusting: z.boolean(),
});

const CreatePrepaidItemBody = z.object({
  description: z.string().min(1),
  totalAmount: DecimalString,
  coverageStart: DateOnly,
  coverageEnd: DateOnly,
  periodCount: z.number().int().positive(),
  expenseAccountId: UuidString,
  moneyAccountId: UuidString,
  entryDate: DateOnly.optional(),
});

const CreateDeferredRevenueItemBody = z.object({
  description: z.string().min(1),
  totalAmount: DecimalString,
  coverageStart: DateOnly,
  coverageEnd: DateOnly,
  periodCount: z.number().int().positive(),
  revenueAccountId: UuidString,
  moneyAccountId: UuidString,
  clientId: UuidString.optional(),
  entryDate: DateOnly.optional(),
});

const AccruedExpenseBody = z.object({
  description: z.string().min(1),
  amount: DecimalString,
  expenseAccountId: UuidString,
  entryDate: DateOnly.optional(),
});

const SettleAccruedExpenseBody = z.object({
  description: z.string().min(1),
  amount: DecimalString,
  moneyAccountId: UuidString,
  entryDate: DateOnly.optional(),
});

const AccruedRevenueBody = z.object({
  description: z.string().min(1),
  amount: DecimalString,
  revenueAccountId: UuidString,
  entryDate: DateOnly.optional(),
});

const CollectAccruedRevenueBody = z.object({
  description: z.string().min(1),
  amount: DecimalString,
  moneyAccountId: UuidString,
  entryDate: DateOnly.optional(),
});

export default async function adjustmentRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ── Prepaid expenses (AC-090, F-43) ──────────────────────────────────

  r.post(
    '/adjustments/prepaid-items',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Record something paid ahead — atomically posts debit Prepaid Expense / credit money location and writes its whole release schedule (F-43)',
        security: [{ bearerAuth: [] }],
        body: CreatePrepaidItemBody,
        response: {
          201: z.object({
            item: PrepaidItemDtoSchema,
            schedule: z.array(AdjustmentScheduleDtoSchema),
            sourceJournalEntryId: UuidString,
            sourceReferenceNumber: z.string(),
          }),
        },
      },
    },
    async (request, reply) => {
      const result = await adjustmentService.createPrepaidItem({
        description: request.body.description,
        totalAmount: request.body.totalAmount,
        coverageStart: toUtcDate(request.body.coverageStart),
        coverageEnd: toUtcDate(request.body.coverageEnd),
        periodCount: request.body.periodCount,
        expenseAccountId: request.body.expenseAccountId,
        moneyAccountId: request.body.moneyAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toPrepaidItemWithScheduleDto(result));
    },
  );

  r.get(
    '/adjustments/prepaid-items',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary: 'List prepaid items',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ includeArchived: z.coerce.boolean().optional() }),
        response: { 200: z.array(PrepaidItemDtoSchema) },
      },
    },
    async (request) => {
      const items = await adjustmentService.listPrepaidItems(request.query);
      return items.map(toPrepaidItemDto);
    },
  );

  // ── Deferred revenue (AC-091, AC-092, F-44) ──────────────────────────

  r.post(
    '/adjustments/deferred-revenue-items',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Record money received before delivery — atomically posts debit money location / credit Unearned Revenue and writes its recognition schedule (F-44)',
        security: [{ bearerAuth: [] }],
        body: CreateDeferredRevenueItemBody,
        response: {
          201: z.object({
            item: DeferredRevenueItemDtoSchema,
            schedule: z.array(AdjustmentScheduleDtoSchema),
            sourceJournalEntryId: UuidString,
            sourceReferenceNumber: z.string(),
          }),
        },
      },
    },
    async (request, reply) => {
      const result = await adjustmentService.createDeferredRevenueItem({
        description: request.body.description,
        totalAmount: request.body.totalAmount,
        coverageStart: toUtcDate(request.body.coverageStart),
        coverageEnd: toUtcDate(request.body.coverageEnd),
        periodCount: request.body.periodCount,
        revenueAccountId: request.body.revenueAccountId,
        moneyAccountId: request.body.moneyAccountId,
        clientId: request.body.clientId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toDeferredRevenueItemWithScheduleDto(result));
    },
  );

  r.get(
    '/adjustments/deferred-revenue-items',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary: 'List deferred revenue items',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          clientId: UuidString.optional(),
        }),
        response: { 200: z.array(DeferredRevenueItemDtoSchema) },
      },
    },
    async (request) => {
      const items = await adjustmentService.listDeferredRevenueItems(request.query);
      return items.map(toDeferredRevenueItemDto);
    },
  );

  // ── Schedules ────────────────────────────────────────────────────────

  r.get(
    '/adjustments/schedules',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary: "One item's whole release/recognition plan, in period order",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          itemType: z.nativeEnum(AdjustmentItemType),
          itemId: UuidString,
        }),
        response: { 200: z.array(AdjustmentScheduleDtoSchema) },
      },
    },
    async (request) => {
      const rows = await adjustmentService.listSchedule(
        request.query.itemType,
        request.query.itemId,
      );
      return rows.map(toAdjustmentScheduleDto);
    },
  );

  r.get(
    '/adjustments/proposals',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Every adjustment DUE in a period, with its amount, the entry it would produce, and one plain sentence about what would be wrong without it (TR-ADJ-01, FR-141, FR-135) — reads only, nothing posts',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ periodStart: DateOnly, periodEnd: DateOnly }),
        response: { 200: z.array(AdjustmentProposalDtoSchema) },
      },
    },
    async (request) => {
      const proposals = await adjustmentService.proposeAdjustments(
        toUtcDate(request.query.periodStart),
        toUtcDate(request.query.periodEnd),
      );
      return proposals.map(toAdjustmentProposalDto);
    },
  );

  r.post(
    '/adjustments/schedules/:id/post',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Accept one proposed adjustment — posts its adjusting entry. Idempotent (TR-JOB-01): a row that already posted answers with that same entry and alreadyPosted: true',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({ entryDate: DateOnly.optional() }).optional(),
        response: { 200: PostedAdjustmentDtoSchema },
      },
    },
    async (request) => {
      const result = await adjustmentService.postAdjustment({
        scheduleId: request.params.id,
        entryDate: request.body?.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return toPostedAdjustmentDto(result);
    },
  );

  r.post(
    '/adjustments/schedules/:id/skip',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Cancel a scheduled adjustment before it posts — never a delete, so the plan stays auditable',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AdjustmentScheduleDtoSchema },
      },
    },
    async (request) => {
      const row = await adjustmentService.skipAdjustment(request.params.id);
      return toAdjustmentScheduleDto(row);
    },
  );

  // ── Accruals: recognized once, settled later (no schedule) ───────────

  r.post(
    '/adjustments/accrued-expenses',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Owed but not yet paid (period end) — debit the expense category, credit Accrued Liability. An adjusting entry',
        security: [{ bearerAuth: [] }],
        body: AccruedExpenseBody,
        response: { 201: AdjustingJournalEntryDtoSchema },
      },
    },
    async (request, reply) => {
      const entry = await adjustmentService.recordAccruedExpense({
        description: request.body.description,
        amount: request.body.amount,
        expenseAccountId: request.body.expenseAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toAdjustingJournalEntryDto(entry));
    },
  );

  r.post(
    '/adjustments/accrued-expenses/settle',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Pay an amount previously accrued — debit Accrued Liability, credit the money location. Not an adjusting entry; this is what takes the pair to zero',
        security: [{ bearerAuth: [] }],
        body: SettleAccruedExpenseBody,
        response: { 201: AdjustingJournalEntryDtoSchema },
      },
    },
    async (request, reply) => {
      const entry = await adjustmentService.settleAccruedExpense({
        description: request.body.description,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toAdjustingJournalEntryDto(entry));
    },
  );

  r.post(
    '/adjustments/accrued-revenue',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Earned but not yet billed (period end) — debit Accrued Revenue, credit the revenue category. An adjusting entry',
        security: [{ bearerAuth: [] }],
        body: AccruedRevenueBody,
        response: { 201: AdjustingJournalEntryDtoSchema },
      },
    },
    async (request, reply) => {
      const entry = await adjustmentService.recordAccruedRevenue({
        description: request.body.description,
        amount: request.body.amount,
        revenueAccountId: request.body.revenueAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toAdjustingJournalEntryDto(entry));
    },
  );

  r.post(
    '/adjustments/accrued-revenue/collect',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['adjustments'],
        summary:
          'Collect revenue previously accrued — debit the money location, credit Accrued Revenue. Not an adjusting entry',
        security: [{ bearerAuth: [] }],
        body: CollectAccruedRevenueBody,
        response: { 201: AdjustingJournalEntryDtoSchema },
      },
    },
    async (request, reply) => {
      const entry = await adjustmentService.collectAccruedRevenue({
        description: request.body.description,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toAdjustingJournalEntryDto(entry));
    },
  );
}
