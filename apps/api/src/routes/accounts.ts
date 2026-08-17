import { AccountType, CashFlowClass, IncomeStatementClass, LiquidityClass } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toAccountSummaryDto } from '../api-contracts/account.js';
import { chartOfAccountsService } from '../services/chart-of-accounts-service/chart-of-accounts.service.js';
import { AccountSummaryDtoSchema, UuidString } from './shared-schemas.js';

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
        querystring: z.object({
          type: z.nativeEnum(AccountType).optional(),
          includeArchived: z.coerce.boolean().optional(),
        }),
        response: { 200: z.array(AccountSummaryDtoSchema) },
      },
    },
    async (request) => {
      const accounts = await chartOfAccountsService.list({
        ...(request.query.type ? { type: request.query.type } : {}),
        ...(request.query.includeArchived !== undefined
          ? { includeArchived: request.query.includeArchived }
          : {}),
      });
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

  // ── Writes (FR-10…FR-14). Until this point the Chart of Accounts was
  //    read-only and fixed at seed time — audit finding AUD-26. ──────────

  const ClassificationFields = {
    liquidityClass: z.nativeEnum(LiquidityClass).nullable().optional(),
    incomeStatementClass: z.nativeEnum(IncomeStatementClass).nullable().optional(),
    cashFlowClass: z.nativeEnum(CashFlowClass).nullable().optional(),
    parentAccountId: UuidString.nullable().optional(),
    isContra: z.boolean().optional(),
    contraOfAccountId: UuidString.nullable().optional(),
  };

  r.get(
    '/accounts/next-code/:type',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: "The next free code in this account type's block",
        description:
          'So a user never has to know the numbering scheme to add an account (FR-10). ' +
          'Only a suggestion — any unused code is accepted, and the engine resolves ' +
          'accounts by semantic role rather than by code, so numbering is presentation.',
        security: [{ bearerAuth: [] }],
        params: z.object({ type: z.nativeEnum(AccountType) }),
        response: { 200: z.object({ code: z.string() }) },
      },
    },
    async (request) => ({
      code: await chartOfAccountsService.suggestNextCode(request.params.type),
    }),
  );

  r.post(
    '/accounts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: 'Add an account to the Chart of Accounts',
        security: [{ bearerAuth: [] }],
        body: z.object({
          // Omit to have the next free code in the block assigned.
          code: z.string().min(1).max(10).optional(),
          name: z.string().min(1).max(120),
          type: z.nativeEnum(AccountType),
          ...ClassificationFields,
        }),
        response: { 201: AccountSummaryDtoSchema },
      },
    },
    async (request, reply) => {
      const account = await chartOfAccountsService.create(request.body);
      return reply.code(201).send(toAccountSummaryDto(account));
    },
  );

  r.patch(
    '/accounts/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: 'Rename, renumber or reclassify an account',
        description:
          'A system account CAN be renamed and renumbered — that is what resolving accounts by ' +
          'semantic role (TR-COA-01) buys. `type` is deliberately not editable: changing it ' +
          'flips the normal balance and would silently restate the sign of every figure ever ' +
          'derived from the account.',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({
          code: z.string().min(1).max(10).optional(),
          name: z.string().min(1).max(120).optional(),
          ...ClassificationFields,
        }),
        response: { 200: AccountSummaryDtoSchema },
      },
    },
    async (request) =>
      toAccountSummaryDto(await chartOfAccountsService.update(request.params.id, request.body)),
  );

  r.post(
    '/accounts/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: 'Retire an account',
        description:
          'Soft delete — nothing is ever destroyed (AC-065). Rejected with 409 while the ' +
          'account carries a balance (FR-12, and the error states the balance), while it holds ' +
          'a semantic role the engine posts to, or while it still has active subaccounts.',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AccountSummaryDtoSchema },
      },
    },
    async (request) => toAccountSummaryDto(await chartOfAccountsService.archive(request.params.id)),
  );

  r.post(
    '/accounts/:id/unarchive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['chart-of-accounts'],
        summary: 'Bring a retired account back into use',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AccountSummaryDtoSchema },
      },
    },
    async (request) =>
      toAccountSummaryDto(await chartOfAccountsService.unarchive(request.params.id)),
  );
}
