import type { DashboardDto } from '@nfos/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toFounderProfileDto } from '../api-contracts/founder.js';
import { toMoneySnapshotDto, toRunwayDto } from '../api-contracts/financial-calculation.js';
import { balanceEngine } from '../services/balance-engine/balance-engine.service.js';
import { financialCalculationService } from '../services/financial-calculation-service/financial-calculation.service.js';
import {
  FounderProfileDtoSchema,
  MoneySnapshotDtoSchema,
  RunwayDtoSchema,
} from './shared-schemas.js';

/**
 * Dashboard — one round trip for the home screen. Pure COMPOSITION of
 * existing service reads (Money Snapshot, both founders' equity, runway);
 * no figure is computed here, only gathered — every number still has
 * exactly one source (Balance Engine / Financial Calculation Service).
 */
export default async function dashboardRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/dashboard',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['dashboard'],
        summary: 'Everything the home screen needs in one call',
        security: [{ bearerAuth: [] }],
        response: {
          200: z.object({
            moneySnapshot: MoneySnapshotDtoSchema,
            founderEquity: z.array(FounderProfileDtoSchema),
            runway: RunwayDtoSchema,
          }),
        },
      },
    },
    async (): Promise<DashboardDto> => {
      const [moneySnapshot, founderEquity, runway] = await Promise.all([
        financialCalculationService.getMoneySnapshot(),
        balanceEngine.getAllFounderEquity(),
        financialCalculationService.getRunway(),
      ]);
      return {
        moneySnapshot: toMoneySnapshotDto(moneySnapshot),
        founderEquity: founderEquity.map(toFounderProfileDto),
        runway: toRunwayDto(runway),
      };
    },
  );
}
