import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toOfficeExpenseDto } from '../api-contracts/office-expense.js';
import { officeExpenseService } from '../services/office-expense-service/office-expense.service.js';
import { OfficeExpenseDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Office Expense Register endpoints (founder decision 2026-08-09).
 * Controller responsibilities only — the atomic register-row-plus-journal
 * write lives in OfficeExpenseService, which posts through the existing
 * Journal/Transaction Engine, never a second ledger.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateOfficeExpenseBody = z.object({
  date: DateOnly.optional(),
  category: z.string().min(1),
  description: z.string().optional(),
  amount: DecimalString,
  moneyAccountId: UuidString,
  responsiblePerson: z.string().min(1),
  note: z.string().optional(),
});

export default async function officeExpenseRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/office-expenses',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['office-expenses'],
        summary:
          'Record an Office Expense — atomically posts its journal entry too (Two-Check Rule/BR-19 may reject)',
        security: [{ bearerAuth: [] }],
        body: CreateOfficeExpenseBody,
        response: { 201: OfficeExpenseDtoSchema },
      },
    },
    async (request, reply) => {
      const officeExpense = await officeExpenseService.createOfficeExpense({
        date: request.body.date ? toUtcDate(request.body.date) : undefined,
        category: request.body.category,
        description: request.body.description,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        responsiblePerson: request.body.responsiblePerson,
        note: request.body.note,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toOfficeExpenseDto(officeExpense));
    },
  );

  r.get(
    '/office-expenses',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['office-expenses'],
        summary: 'List Office Expenses',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          moneyAccountId: UuidString.optional(),
        }),
        response: { 200: z.array(OfficeExpenseDtoSchema) },
      },
    },
    async (request) => {
      const items = await officeExpenseService.listOfficeExpenses(request.query);
      return items.map(toOfficeExpenseDto);
    },
  );

  r.get(
    '/office-expenses/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['office-expenses'],
        summary: 'Get one Office Expense',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: OfficeExpenseDtoSchema },
      },
    },
    async (request) => {
      const officeExpense = await officeExpenseService.getOfficeExpense(request.params.id);
      return toOfficeExpenseDto(officeExpense);
    },
  );

  r.post(
    '/office-expenses/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['office-expenses'],
        summary: 'Archive an Office Expense entry (soft-delete — never touches its journal entry)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await officeExpenseService.archiveOfficeExpense(request.params.id);
      return reply.status(204).send();
    },
  );
}
