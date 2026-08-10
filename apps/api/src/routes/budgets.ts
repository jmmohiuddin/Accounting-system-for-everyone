import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toBudgetDto } from '../api-contracts/budget.js';
import { budgetService } from '../services/budget-service/budget.service.js';
import { BudgetDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Budget endpoints (Architecture §16, founder decision 2026-08-10).
 * Controller responsibilities only — every RULE lives in BudgetService. A
 * Budget never posts to the ledger and never blocks a posting (EX-07:
 * "nudge, don't block").
 */

const MonthOnly = z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toMonthStart(monthOnly: string): Date {
  return new Date(`${monthOnly}-01T00:00:00.000Z`);
}

const CreateBudgetBody = z.object({
  categoryAccountCode: z.string().min(1),
  month: MonthOnly,
  amount: DecimalString,
});

const UpdateBudgetBody = z.object({
  amount: DecimalString,
});

export default async function budgetRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/budgets',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['budgets'],
        summary: 'Create a monthly spending Budget for an EXPENSE category',
        security: [{ bearerAuth: [] }],
        body: CreateBudgetBody,
        response: { 201: BudgetDtoSchema },
      },
    },
    async (request, reply) => {
      const budget = await budgetService.createBudget({
        categoryAccountCode: request.body.categoryAccountCode,
        month: toMonthStart(request.body.month),
        amount: request.body.amount,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toBudgetDto(budget));
    },
  );

  r.get(
    '/budgets',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['budgets'],
        summary: 'List Budgets, each with live-computed used/remaining/status',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          month: MonthOnly.optional(),
          includeArchived: z.coerce.boolean().optional(),
        }),
        response: { 200: z.array(BudgetDtoSchema) },
      },
    },
    async (request) => {
      const budgets = await budgetService.listBudgets({
        month: request.query.month ? toMonthStart(request.query.month) : undefined,
        includeArchived: request.query.includeArchived,
      });
      return budgets.map(toBudgetDto);
    },
  );

  r.get(
    '/budgets/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['budgets'],
        summary: 'Get one Budget',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: BudgetDtoSchema },
      },
    },
    async (request) => {
      const budget = await budgetService.getBudget(request.params.id);
      return toBudgetDto(budget);
    },
  );

  r.patch(
    '/budgets/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['budgets'],
        summary: "Update a Budget's amount",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateBudgetBody,
        response: { 200: BudgetDtoSchema },
      },
    },
    async (request) => {
      const budget = await budgetService.updateBudget(request.params.id, request.body);
      return toBudgetDto(budget);
    },
  );

  r.post(
    '/budgets/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['budgets'],
        summary: 'Archive a Budget (soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await budgetService.archiveBudget(request.params.id);
      return reply.status(204).send();
    },
  );
}
