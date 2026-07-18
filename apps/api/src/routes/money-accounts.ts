import { MoneyAccountType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toMoneyAccountDto } from '../api-contracts/money-account.js';
import { moneyAccountService } from '../services/money-account-service/money-account.service.js';
import { MoneyAccountDtoSchema, UuidString } from './shared-schemas.js';

export default async function moneyAccountRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/money-accounts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-accounts'],
        summary: 'List Money Locations with live balances',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ includeArchived: z.coerce.boolean().optional() }),
        response: { 200: z.array(MoneyAccountDtoSchema) },
      },
    },
    async (request) => {
      const accounts = await moneyAccountService.list(request.query.includeArchived ?? false);
      return accounts.map(toMoneyAccountDto);
    },
  );

  r.post(
    '/money-accounts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-accounts'],
        summary: 'Create a Money Location (bank / wallet / cash)',
        security: [{ bearerAuth: [] }],
        body: z.object({
          type: z.nativeEnum(MoneyAccountType),
          name: z.string().min(1).max(200),
        }),
        response: { 201: MoneyAccountDtoSchema },
      },
    },
    async (request, reply) => {
      const account = await moneyAccountService.create(request.body);
      return reply.status(201).send(toMoneyAccountDto(account));
    },
  );

  r.get(
    '/money-accounts/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-accounts'],
        summary: 'One Money Location with its live balance',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: MoneyAccountDtoSchema },
      },
    },
    async (request) => {
      return toMoneyAccountDto(await moneyAccountService.getById(request.params.id));
    },
  );

  r.patch(
    '/money-accounts/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-accounts'],
        summary: 'Rename a Money Location (metadata only -- id, type, and history are untouched)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({ name: z.string().min(1).max(200) }),
        response: { 200: MoneyAccountDtoSchema },
      },
    },
    async (request) => {
      const account = await moneyAccountService.rename(request.params.id, request.body);
      return toMoneyAccountDto(account);
    },
  );

  r.post(
    '/money-accounts/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['money-accounts'],
        summary: 'Archive a Money Location (soft delete, DL-01)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await moneyAccountService.archive(request.params.id);
      return reply.status(204).send(null);
    },
  );
}
