import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toFounderEquityStatementDto, toTrialBalanceDto } from '../api-contracts/report.js';
import { reportService } from '../services/report-service/report.service.js';
import {
  FounderEquityStatementDtoSchema,
  TrialBalanceDtoSchema,
  UuidString,
} from './shared-schemas.js';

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
}
