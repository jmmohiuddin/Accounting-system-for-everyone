import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toMoneyDepositDto } from '../api-contracts/money-deposit.js';
import { moneyDepositService } from '../services/money-deposit-service/money-deposit.service.js';
import { MoneyDepositDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Money Deposit register endpoints — "Add Money to an Account" (founder
 * direction 2026-08-12). Controller responsibilities only — the atomic
 * register-row-plus-journal write lives in MoneyDepositService, which
 * posts through the existing Journal/Transaction Engine, never a second
 * ledger.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');
const MoneyDepositReasonSchema = z.enum([
  'OWNER_CAPITAL',
  'CLIENT_PAYMENT',
  'OTHER_INCOME',
  'FOUNDER_LOAN',
]);

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateMoneyDepositBody = z.object({
  date: DateOnly.optional(),
  amount: DecimalString,
  moneyAccountId: UuidString,
  reason: MoneyDepositReasonSchema,
  relatedFounderId: UuidString.optional(),
  note: z.string().optional(),
});

export default async function moneyDepositRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/money-deposits',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-deposits'],
        summary:
          'Add money to an account — atomically posts its journal entry too (Two-Check Rule/BR-19 may reject)',
        security: [{ bearerAuth: [] }],
        body: CreateMoneyDepositBody,
        response: { 201: MoneyDepositDtoSchema },
      },
    },
    async (request, reply) => {
      const moneyDeposit = await moneyDepositService.createMoneyDeposit({
        date: request.body.date ? toUtcDate(request.body.date) : undefined,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        reason: request.body.reason,
        relatedFounderId: request.body.relatedFounderId,
        note: request.body.note,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toMoneyDepositDto(moneyDeposit));
    },
  );

  r.get(
    '/money-deposits',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-deposits'],
        summary: 'List Money Deposits',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          moneyAccountId: UuidString.optional(),
        }),
        response: { 200: z.array(MoneyDepositDtoSchema) },
      },
    },
    async (request) => {
      const items = await moneyDepositService.listMoneyDeposits(request.query);
      return items.map(toMoneyDepositDto);
    },
  );

  r.get(
    '/money-deposits/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-deposits'],
        summary: 'Get one Money Deposit',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: MoneyDepositDtoSchema },
      },
    },
    async (request) => {
      const moneyDeposit = await moneyDepositService.getMoneyDeposit(request.params.id);
      return toMoneyDepositDto(moneyDeposit);
    },
  );

  r.post(
    '/money-deposits/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-deposits'],
        summary: 'Archive a Money Deposit entry (soft-delete — never touches its journal entry)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await moneyDepositService.archiveMoneyDeposit(request.params.id);
      return reply.status(204).send();
    },
  );
}
