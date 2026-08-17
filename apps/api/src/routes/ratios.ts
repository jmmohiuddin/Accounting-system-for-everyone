import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toRatioReportDto, toRatioTrendReportDto } from '../api-contracts/ratio.js';
import { ratioService } from '../services/ratio-service/ratio.service.js';
import { MoneyString } from './shared-schemas.js';

/**
 * Financial ratios (M17, FR-160…FR-166).
 *
 * ── No `basis` parameter, deliberately ──────────────────────────────────
 *
 * Every other statement route takes one. This one does not, and refusing it
 * at the schema is the honest answer rather than accepting it and
 * discarding it: a ratio divides a period's earnings by a position's
 * balances, and this system does not produce a money-movement Balance Sheet
 * at all (TR-RPT-03). There is no second basis for these figures to be on.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

function startOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function endOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T23:59:59.999Z`);
}

const RatioPeriodQuery = z.object({ startDate: DateOnly, endDate: DateOnly });

/** Not a `MoneyString`: a ratio is a count of times, a share, a percentage
 * or a number of days, carrying one or two decimals depending on which. The
 * server fixes the places; this only asserts a plain signed decimal. */
const RatioValueString = z.string().regex(/^-?\d+\.\d{1,2}$/);

const RatioAverageEndpointsSchema = z.object({
  openingLabel: z.string(),
  opening: MoneyString,
  openingDisplay: z.string(),
  closingLabel: z.string(),
  closing: MoneyString,
  closingDisplay: z.string(),
});

const RatioInputFigureSchema = z.object({
  label: z.string(),
  value: MoneyString,
  display: z.string(),
  source: z.enum(['BALANCE_SHEET', 'INCOME_STATEMENT', 'DERIVED']),
  moment: z.enum(['CLOSING', 'OPENING', 'PERIOD', 'NONE']),
  statementLine: z.string(),
  endpoints: RatioAverageEndpointsSchema.nullable(),
});

const RatioKeySchema = z.enum([
  'CURRENT_RATIO',
  'QUICK_RATIO',
  'RETURN_ON_ASSETS',
  'RETURN_ON_EQUITY',
  'GROSS_PROFIT_MARGIN',
  'DEBT_RATIO',
  'DEBT_TO_EQUITY',
  'INVENTORY_TURNOVER',
  'INVENTORY_PERIOD',
  'RECEIVABLES_TURNOVER',
  'AVERAGE_COLLECTION_PERIOD',
]);

/**
 * Every one of the five parts §28 requires is on this schema, and four of
 * them are NOT nullable.
 *
 * That is load-bearing rather than tidy. The response serializer ENFORCES
 * this object (see shared-schemas.ts), so a future change that stopped
 * producing a limitation would fail here rather than shipping a bare number
 * to a founder. `value`, `display` and `reading` are nullable together
 * because an unavailable ratio genuinely has none of the three — and
 * `unavailable` then carries the sentence that stands in their place.
 */
const RatioSchema = z.object({
  key: RatioKeySchema,
  name: z.string(),
  plainName: z.string(),
  category: z.enum(['LIQUIDITY', 'PROFITABILITY', 'LEVERAGE', 'ACTIVITY']),
  unit: z.enum(['RATIO', 'PERCENT', 'TIMES', 'DAYS']),
  formula: z.string(),
  inputs: z.array(RatioInputFigureSchema),
  value: RatioValueString.nullable(),
  display: z.string().nullable(),
  reading: z.string().nullable(),
  limitation: z.string(),
  unavailable: z
    .object({
      code: z.enum(['ZERO_DENOMINATOR', 'NEGATIVE_DENOMINATOR', 'NO_INVENTORY_TRACKED']),
      label: z.string(),
      sentence: z.string(),
    })
    .nullable(),
  presented: z.boolean(),
});

const RatioReportDtoSchema = z.object({
  periodStart: z.string(),
  periodEnd: z.string(),
  asOf: z.string(),
  openingAsOf: z.string(),
  basis: z.literal('ACCRUAL'),
  basisNote: z.string(),
  generatedAt: z.string(),
  ratios: z.array(RatioSchema),
  // FR-166: both sides of the trade-off are separate required fields, so a
  // response carrying only the reassuring half cannot serialize.
  leverage: z.object({
    heading: z.string(),
    upside: z.string(),
    downside: z.string(),
    worked: z.string().nullable(),
  }),
  notes: z.array(z.string()),
});

const RatioTrendReportDtoSchema = z.object({
  generatedAt: z.string(),
  points: z.array(
    z.object({
      periodStart: z.string(),
      periodEnd: z.string(),
      label: z.string(),
      values: z.array(
        z.object({
          key: RatioKeySchema,
          value: RatioValueString.nullable(),
          display: z.string().nullable(),
          unavailableLabel: z.string().nullable(),
        }),
      ),
    }),
  ),
});

export default async function ratioRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/ratios',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'The eleven financial ratios for a period, each with its reading (FR-160…FR-166)',
        description:
          'Every ratio ships with five things and renders only when it has all of them: the ' +
          'value, the formula, the input figures with the statement line each came from, a ' +
          'one-sentence reading, and its limitation (PRD §28). Where a ratio cannot be ' +
          'computed it carries no value at all and says why instead — never a zero, never an ' +
          'infinity, never a blank (FR-164). A negative denominator is refused as well as a ' +
          'zero one: equity really can be negative, and dividing by it yields a finite number ' +
          'that points the wrong way. Inventory turnover and inventory period report "no ' +
          'inventory is tracked", which is a different statement from "not meaningful" and is ' +
          'kept different. Ratios needing an average show both endpoints they averaged ' +
          '(FR-165). Every division happens here, in exact decimal arithmetic (A6).',
        security: [{ bearerAuth: [] }],
        querystring: RatioPeriodQuery.strict(),
        response: { 200: RatioReportDtoSchema },
      },
    },
    async (request) =>
      toRatioReportDto(
        await ratioService.getRatios({
          startDate: startOfUtcDay(request.query.startDate),
          endDate: endOfUtcDay(request.query.endDate),
        }),
      ),
  );

  r.get(
    '/ratios/trend',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'The same ratios over the last twelve periods (FR-163)',
        description:
          'Values only — the reading and the limitation do not change from period to period, ' +
          'and shipping them twelve times over would be twelve times the payload for one ' +
          "sparkline. The step is the period's own length in whole calendar months, so a " +
          'monthly period walks back month by month and an annual one year by year. A point ' +
          'with no value still says which kind of "no value" it is, so a gap in a line is ' +
          'never a mystery. Its own endpoint because it costs a dozen times what one period ' +
          'costs; a client asks for it when a reader wants it.',
        security: [{ bearerAuth: [] }],
        querystring: RatioPeriodQuery.extend({
          periods: z.coerce.number().int().min(1).max(24).optional(),
        }).strict(),
        response: { 200: RatioTrendReportDtoSchema },
      },
    },
    async (request) =>
      toRatioTrendReportDto(
        await ratioService.getRatioTrend({
          startDate: startOfUtcDay(request.query.startDate),
          endDate: endOfUtcDay(request.query.endDate),
          ...(request.query.periods !== undefined ? { periods: request.query.periods } : {}),
        }),
      ),
  );
}
