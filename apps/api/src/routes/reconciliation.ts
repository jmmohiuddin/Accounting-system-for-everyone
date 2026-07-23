import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ValidationError } from '../errors/AppError.js';
import type { StatementColumnMapping } from '../lib/statement-parser.js';
import {
  toImportStatementResultDto,
  toReconciliationMatchDto,
  toReconciliationReportDto,
  toReconciliationWorkspaceDto,
  toStatementImportDto,
} from '../api-contracts/reconciliation.js';
import { reconciliationService } from '../services/reconciliation-service/reconciliation.service.js';
import type { UnknownClassification } from '../services/reconciliation-service/types.js';
import {
  ImportStatementResultDtoSchema,
  ReconciliationMatchDtoSchema,
  ReconciliationReportDtoSchema,
  ReconciliationWorkspaceDtoSchema,
  StatementImportDtoSchema,
  UuidString,
} from './shared-schemas.js';

/**
 * Bank Reconciliation Engine endpoints (Architecture §12, founder
 * decisions 2026-07-21). Controller responsibilities only: parse the
 * multipart upload, validate, call Reconciliation Service. Every RULE
 * (matching, correction, completion, the balance hard-stop) lives in the
 * service — this file never touches the ledger or the reconciliation
 * tables directly.
 *
 * Statement import is the one multipart endpoint in this API
 * (`plugins/multipart.ts`) — it reads `request.parts()` directly rather
 * than a zod `body` schema (multipart isn't JSON), then validates the
 * assembled text fields with the same zod schemas by calling `.parse()`
 * explicitly; a thrown `ZodError` is already handled identically to a
 * route-schema validation failure by the global error handler.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'Expected a decimal amount');

const ImportStatementFields = z.object({
  moneyAccountId: UuidString,
  periodStart: DateOnly,
  periodEnd: DateOnly,
  openingBalance: DecimalString,
  closingBalance: DecimalString,
  columnMapping: z.string().min(1),
});

const StatementColumnMappingSchema = z
  .object({
    dateColumn: z.string().min(1),
    amountColumn: z.string().min(1).optional(),
    debitColumn: z.string().min(1).optional(),
    creditColumn: z.string().min(1).optional(),
    descriptionColumn: z.string().min(1),
    referenceColumn: z.string().min(1).optional(),
  })
  .refine((m) => m.amountColumn ?? (m.debitColumn && m.creditColumn), {
    message: 'Provide either amountColumn, or both debitColumn and creditColumn',
  });

const UnknownClassificationSchema = z.discriminatedUnion('transactionType', [
  z.object({
    transactionType: z.literal('EXPENSE'),
    categoryAccountCode: z.string().min(1),
    description: z.string().min(1),
  }),
  z.object({
    transactionType: z.literal('INCOME'),
    categoryAccountCode: z.string().min(1),
    description: z.string().min(1),
  }),
  z.object({ transactionType: z.literal('CAPITAL_CONTRIBUTION'), founderId: UuidString }),
  z.object({ transactionType: z.literal('CAPITAL_RETURN'), founderId: UuidString }),
  z.object({ transactionType: z.literal('PROFIT_WITHDRAWAL'), founderId: UuidString }),
  z.object({
    transactionType: z.literal('TRANSFER'),
    otherMoneyAccountId: UuidString,
    description: z.string().min(1),
  }),
]);

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

export default async function reconciliationRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/reconciliation/statement-imports',
    {
      preHandler: app.requireFounder,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        tags: ['reconciliation'],
        summary: 'Import a bank/wallet statement (CSV) and run the automatic matching pass',
        security: [{ bearerAuth: [] }],
        response: { 201: ImportStatementResultDtoSchema },
      },
    },
    async (request, reply) => {
      let csvContent: string | null = null;
      let fileName: string | null = null;
      const fields: Record<string, string> = {};

      for await (const part of request.parts()) {
        if (part.type === 'file') {
          fileName = part.filename;
          csvContent = (await part.toBuffer()).toString('utf8');
        } else {
          fields[part.fieldname] = part.value as string;
        }
      }

      if (!csvContent || !fileName) {
        throw new ValidationError('A statement file is required');
      }

      const parsedFields = ImportStatementFields.parse(fields);
      let rawMapping: unknown;
      try {
        rawMapping = JSON.parse(parsedFields.columnMapping);
      } catch {
        throw new ValidationError('columnMapping must be valid JSON');
      }
      const columnMapping: StatementColumnMapping = StatementColumnMappingSchema.parse(rawMapping);

      const result = await reconciliationService.importStatement({
        moneyAccountId: parsedFields.moneyAccountId,
        periodStart: toUtcDate(parsedFields.periodStart),
        periodEnd: toUtcDate(parsedFields.periodEnd),
        openingBalance: parsedFields.openingBalance,
        closingBalance: parsedFields.closingBalance,
        fileName,
        csvContent,
        columnMapping,
        importedByFounderId: request.user.founderId,
      });

      return reply.status(201).send(toImportStatementResultDto(result));
    },
  );

  r.get(
    '/reconciliation/money-accounts/:moneyAccountId/statement-imports',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary: 'Every statement import for one Money Account, newest period first',
        security: [{ bearerAuth: [] }],
        params: z.object({ moneyAccountId: UuidString }),
        response: { 200: z.array(StatementImportDtoSchema) },
      },
    },
    async (request) => {
      const imports = await reconciliationService.listForMoneyAccount(
        request.params.moneyAccountId,
      );
      return imports.map(toStatementImportDto);
    },
  );

  r.get(
    '/reconciliation/statement-imports/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary: 'The matching workspace for one statement import — lines and every match row',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ReconciliationWorkspaceDtoSchema },
      },
    },
    async (request) => {
      return toReconciliationWorkspaceDto(
        await reconciliationService.getWorkspace(request.params.id),
      );
    },
  );

  r.get(
    '/reconciliation/statement-imports/:id/report',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary: 'The most recently generated Reconciliation Report for this import, if any',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ReconciliationReportDtoSchema.nullable() },
      },
    },
    async (request) => {
      const report = await reconciliationService.getLatestReport(request.params.id);
      return report ? toReconciliationReportDto(report) : null;
    },
  );

  r.post(
    '/reconciliation/statement-imports/:id/complete',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary:
          'Complete reconciliation — hard-stops unless every item is resolved and the balance matches exactly (§12.2)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ReconciliationReportDtoSchema },
      },
    },
    async (request) => {
      const report = await reconciliationService.completeReconciliation(
        request.params.id,
        request.user.founderId,
      );
      return toReconciliationReportDto(report);
    },
  );

  r.post(
    '/reconciliation/statement-imports/:id/reopen',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary:
          'Reopen a completed reconciliation (allowed until Fiscal Period Locking exists — founder decision 2026-07-21)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: z.object({ id: UuidString, status: z.literal('IN_PROGRESS') }) },
      },
    },
    async (request) => {
      const reopened = await reconciliationService.reopenReconciliation(
        request.params.id,
        request.user.founderId,
      );
      return { id: reopened.id, status: 'IN_PROGRESS' as const };
    },
  );

  r.post(
    '/reconciliation/matches/:id/confirm',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary: 'AMBIGUOUS: confirm this candidate as the real match (siblings become IGNORED)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ReconciliationMatchDtoSchema },
      },
    },
    async (request) => {
      const match = await reconciliationService.confirmAmbiguousMatch(
        request.params.id,
        request.user.founderId,
      );
      return toReconciliationMatchDto(match);
    },
  );

  r.post(
    '/reconciliation/matches/:id/resolve-duplicate',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary:
          'DUPLICATE_CANDIDATE: this row is the erroneous duplicate — reverse it (never automatic)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ReconciliationMatchDtoSchema },
      },
    },
    async (request) => {
      const match = await reconciliationService.resolveDuplicate(
        request.params.id,
        request.user.founderId,
      );
      return toReconciliationMatchDto(match);
    },
  );

  r.post(
    '/reconciliation/matches/:id/investigate',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary:
          'STATEMENT_ANOMALY: record investigation findings — manual only, never posts anything',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({ notes: z.string().min(1).max(2000) }),
        response: { 200: z.array(ReconciliationMatchDtoSchema) },
      },
    },
    async (request) => {
      const resolved = await reconciliationService.investigateAnomaly(
        request.params.id,
        request.user.founderId,
        request.body.notes,
      );
      return resolved.map(toReconciliationMatchDto);
    },
  );

  r.post(
    '/reconciliation/matches/:id/accept-correction',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary: 'WRONG_AMOUNT / WRONG_DATE: reverse the original and post a corrected replacement',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ReconciliationMatchDtoSchema },
      },
    },
    async (request) => {
      const match = await reconciliationService.acceptCorrection(
        request.params.id,
        request.user.founderId,
      );
      return toReconciliationMatchDto(match);
    },
  );

  r.post(
    '/reconciliation/matches/:id/classify',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reconciliation'],
        summary: 'UNKNOWN: classify as a real transaction type, dated to the statement line',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UnknownClassificationSchema,
        response: { 200: ReconciliationMatchDtoSchema },
      },
    },
    async (request) => {
      const match = await reconciliationService.classifyUnknown(
        request.params.id,
        request.user.founderId,
        request.body as UnknownClassification,
      );
      return toReconciliationMatchDto(match);
    },
  );
}
