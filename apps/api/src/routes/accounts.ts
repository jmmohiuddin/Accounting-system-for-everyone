import { AccountType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toAccountSummaryDto } from '../api-contracts/account.js';
import { chartOfAccountsService } from '../services/chart-of-accounts-service/chart-of-accounts.service.js';
import { AccountSummaryDtoSchema } from './shared-schemas.js';

export default async function accountRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/accounts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: 'List the Chart of Accounts',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ type: z.nativeEnum(AccountType).optional() }),
        response: { 200: z.array(AccountSummaryDtoSchema) },
      },
    },
    async (request) => {
      const accounts = await chartOfAccountsService.list(
        request.query.type ? { type: request.query.type } : undefined,
      );
      return accounts.map(toAccountSummaryDto);
    },
  );

  r.get(
    '/accounts/:code',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: 'One account by its Chart of Accounts code',
        security: [{ bearerAuth: [] }],
        params: z.object({ code: z.string().min(1).max(10) }),
        response: { 200: AccountSummaryDtoSchema },
      },
    },
    async (request) => {
      return toAccountSummaryDto(await chartOfAccountsService.getByCode(request.params.code));
    },
  );
}
