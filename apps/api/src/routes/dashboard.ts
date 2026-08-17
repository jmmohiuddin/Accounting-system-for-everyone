import type { DashboardDto, NeedsAttentionDto } from '@nfos/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toFounderProfileDto } from '../api-contracts/founder.js';
import {
  toMoneySnapshotDto,
  toNeedsAttentionDto,
  toRunwayDto,
} from '../api-contracts/financial-calculation.js';
import { balanceEngine } from '../services/balance-engine/balance-engine.service.js';
import { financialCalculationService } from '../services/financial-calculation-service/financial-calculation.service.js';
import { needsAttentionService } from '../services/financial-calculation-service/attention.js';
import {
  FounderProfileDtoSchema,
  MoneySnapshotDtoSchema,
  RunwayDtoSchema,
} from './shared-schemas.js';

const AttentionItemDtoSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'INTEGRITY_CHECK_FAILED',
    'STATEMENT_NOT_FINISHED',
    'ADJUSTMENT_WAITING',
    'PERIOD_PAST_ITS_END',
    'OVERDUE_FROM_CLIENTS',
    'OVERDUE_TO_VENDORS',
    'COULD_NOT_CHECK',
  ]),
  severity: z.enum(['CRITICAL', 'ACTION']),
  title: z.string(),
  // `.min(1)` on both, so a future item that names a problem and offers no
  // instruction or no destination fails the response schema rather than
  // shipping as a nag (FR-176).
  whatToDo: z.string().min(1),
  actionLabel: z.string().min(1),
  actionHref: z.string().min(1),
  count: z.number().int().nullable(),
  amount: z.string().nullable(),
});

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

  /**
   * "What needs your attention" (FR-176).
   *
   * A SEPARATE call from `/dashboard`, not another key on it. The integrity
   * probe behind this runs every ledger invariant across the whole ledger,
   * and the home screen's money figures must never wait on it — the page
   * already loads its other reads independently for exactly this reason.
   * Folding it in would also mean a single failing probe could take the
   * founder's money snapshot down with it.
   *
   * Composition only, same discipline as the read above: every count,
   * total, verdict and priority is decided inside the service (principle
   * A6 — the client computes nothing financial, and that includes deciding
   * which problem is the worst one).
   */
  r.get(
    '/dashboard/attention',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['dashboard'],
        summary: 'What needs the founder’s attention right now',
        description:
          'Aggregates every outstanding signal in the product — a failed integrity check, an ' +
          'unfinished bank statement, a waiting month-end adjustment, a period past its end ' +
          'date, and overdue money in both directions. Every item states what to do and where ' +
          'to do it. A source that cannot be read becomes a visible item rather than silence, ' +
          'because "we could not check" and "nothing is wrong" are different answers.',
        security: [{ bearerAuth: [] }],
        response: {
          200: z.object({
            checkedAt: z.string(),
            items: z.array(AttentionItemDtoSchema),
          }),
        },
      },
    },
    async (): Promise<NeedsAttentionDto> => {
      const checkedAt = new Date();
      const items = await needsAttentionService.getNeedsAttention(checkedAt);
      return toNeedsAttentionDto(items, checkedAt);
    },
  );
}
