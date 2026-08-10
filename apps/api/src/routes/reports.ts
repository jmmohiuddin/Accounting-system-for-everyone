import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toFounderEquityStatementDto,
  toProfitAndLossDto,
  toTrialBalanceDto,
  toVatSummaryDto,
} from '../api-contracts/report.js';
import { reportService } from '../services/report-service/report.service.js';
import {
  FounderEquityStatementDtoSchema,
  ProfitAndLossDtoSchema,
  TrialBalanceDtoSchema,
  UuidString,
  VatSummaryDtoSchema,
} from './shared-schemas.js';

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

function startOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function endOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T23:59:59.999Z`);
}

export default async function reportRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/reports/trial-balance',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Trial balance (live, computed from the journal)',
        security: [{ bearerAuth: [] }],
        response: { 200: TrialBalanceDtoSchema },
      },
    },
    async () => toTrialBalanceDto(await reportService.getTrialBalance()),
  );

  r.get(
    '/reports/founder-equity/:founderId',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: "A founder's equity statement (Capital + Profit Share, running balances)",
        security: [{ bearerAuth: [] }],
        params: z.object({ founderId: UuidString }),
        response: { 200: FounderEquityStatementDtoSchema },
      },
    },
    async (request) =>
      toFounderEquityStatementDto(
        await reportService.getFounderEquityStatement(request.params.founderId),
      ),
  );

  r.get(
    '/reports/profit-and-loss',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Profit & Loss for a founder-chosen period (Architecture §26)',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
        response: { 200: ProfitAndLossDtoSchema },
      },
    },
    async (request) =>
      toProfitAndLossDto(
        await reportService.getProfitAndLoss(
          startOfUtcDay(request.query.startDate),
          endOfUtcDay(request.query.endDate),
        ),
      ),
  );

  r.get(
    '/reports/vat-summary',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'VAT collected in a chosen period, plus the current VAT Payable balance',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
        response: { 200: VatSummaryDtoSchema },
      },
    },
    async (request) =>
      toVatSummaryDto(
        await reportService.getVatSummary(
          startOfUtcDay(request.query.startDate),
          endOfUtcDay(request.query.endDate),
        ),
      ),
  );
}
