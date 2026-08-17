import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toCapitalisationGuidanceDto, toPolicySettingDto } from '../api-contracts/policy.js';
import { policyService } from '../services/policy-service/policy.service.js';

/**
 * Business settings — FR-03, FR-04.
 *
 * These are the first write endpoints the Policy table has ever had.
 * `PolicyRepository` was `findAll` + `findByKey` and nothing else, so
 * "set materiality and capitalization thresholds" was not un-surfaced, it
 * was impossible.
 *
 * Every figure and every sentence in these responses is decided by the
 * Policy Service (principle A6). The client renders a control for the
 * `kind` it is told and sends back a value; it does not know what a legal
 * tolerance is, what the default was, or which settings exist.
 */

/** Anything the register can legally hold. Deliberately permissive: the
 * per-key validator is the authority on what a value may be, and a second,
 * looser opinion in the route schema would only ever disagree with it. */
const PolicyValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.record(z.string(), z.number()),
]);

const PolicySettingDtoSchema = z.object({
  key: z.string(),
  kind: z.enum(['MONEY', 'INTEGER', 'BOOLEAN', 'WEIGHTS', 'CHOICE']),
  label: z.string().min(1),
  help: z.string().min(1),
  // `.min(1)` for the same reason the attention panel requires an
  // instruction: a setting that cannot say what it changes has no business
  // being on a settings screen.
  effect: z.string().min(1),
  value: PolicyValueSchema,
  defaultValue: PolicyValueSchema,
  // CHOICE only. Optional rather than nullable so the field is simply
  // absent for the other kinds — the serializer strips anything not in the
  // schema, so without this line a chooser would arrive with no choices and
  // the screen would render a text box for it.
  options: z
    .array(
      z.object({
        value: z.string(),
        label: z.string().min(1),
        help: z.string().min(1),
        caution: z.string().min(1).optional(),
      }),
    )
    .optional(),
  customised: z.boolean(),
  updatedAt: z.string().nullable(),
});

const CapitalisationGuidanceDtoSchema = z.object({
  amount: z.string(),
  threshold: z.string(),
  recommendation: z.enum(['EQUIPMENT_REGISTER', 'RUNNING_COST']),
  reason: z.string().min(1),
});

/** A positive decimal with at most two places — the same shape every money
 * input in this API accepts. */
const MoneyQueryString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount, such as 50000.00');

export default async function policyRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/policies',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['settings'],
        summary: 'The business settings a founder can change',
        description:
          'Returns only settings that something in the product actually reads. A setting a ' +
          'founder can edit that changes nothing is worse than no setting at all, so the ' +
          'register withholds the ones with no consumer and states why in the source.',
        security: [{ bearerAuth: [] }],
        response: { 200: z.object({ settings: z.array(PolicySettingDtoSchema) }) },
      },
    },
    async () => ({ settings: (await policyService.listSettings()).map(toPolicySettingDto) }),
  );

  r.patch(
    '/policies/:key',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['settings'],
        summary: 'Change one business setting',
        description:
          'Validates against the setting’s own rules and stores the normalised value. Rejects a ' +
          'key that is not a setting, and a setting nothing reads yet.',
        security: [{ bearerAuth: [] }],
        params: z.object({ key: z.string() }),
        body: z.object({ value: PolicyValueSchema }),
        response: { 200: PolicySettingDtoSchema },
      },
    },
    async (request) =>
      toPolicySettingDto(await policyService.setValue(request.params.key, request.body.value)),
  );

  r.get(
    '/policies/capitalisation-guidance',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['settings'],
        summary: 'Should a purchase of this size go in the equipment register?',
        description:
          'FR-111 — a recommendation with its reason, measured against the founder’s own ' +
          'capitalization threshold (FR-04). Never a rule: nothing in this product refuses a ' +
          'purchase because of it, and the answer is written to be shown as advice.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ amount: MoneyQueryString }),
        response: { 200: CapitalisationGuidanceDtoSchema },
      },
    },
    async (request) =>
      toCapitalisationGuidanceDto(
        await policyService.getCapitalisationGuidance(request.query.amount),
      ),
  );
}
