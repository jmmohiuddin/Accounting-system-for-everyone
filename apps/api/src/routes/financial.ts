import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toMoneySnapshotDto, toRunwayDto } from '../api-contracts/financial-calculation.js';
import { financialCalculationService } from '../services/financial-calculation-service/financial-calculation.service.js';
import { MoneySnapshotDtoSchema, RunwayDtoSchema } from './shared-schemas.js';

export default async function financialRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/financial/money-snapshot',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['financial'],
        summary: 'Money Snapshot (BR-18): liquid + assets = net worth',
        security: [{ bearerAuth: [] }],
        response: { 200: MoneySnapshotDtoSchema },
      },
    },
    async () => toMoneySnapshotDto(await financialCalculationService.getMoneySnapshot()),
  );

  r.get(
    '/financial/runway',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['financial'],
        summary: 'Runway (CF-02): liquid balance vs trailing average monthly expense',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          trailingMonths: z.coerce.number().int().min(1).max(24).optional(),
        }),
        response: { 200: RunwayDtoSchema },
      },
    },
    async (request) =>
      toRunwayDto(await financialCalculationService.getRunway(request.query.trailingMonths)),
  );
}
