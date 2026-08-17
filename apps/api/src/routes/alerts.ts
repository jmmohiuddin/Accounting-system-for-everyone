import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AlertDtoSchema,
  AlertStatusSchema,
  VerificationCheckOutcomeDtoSchema,
  toAlertDto,
  toVerificationCheckOutcomeDto,
} from '../api-contracts/alert.js';
import { alertingService } from '../services/alerting-service/alerting.service.js';

/**
 * Alerting (FR-194).
 *
 * Three endpoints, and each is one of the three things an alert has to be:
 * queryable, acknowledgeable, and raised by something other than a person
 * noticing.
 *
 * ── Why the check is a POST and not a GET ───────────────────────────────
 *
 * It writes. A run that finds a new failure appends a record to the audit
 * trail and publishes an event; a run that finds the books sound closes
 * every alert still standing. `GET /verification/report` is the read-only
 * way to ask the same question and it remains the one a screen calls —
 * this endpoint is for whatever decides it is time to tell somebody.
 *
 * ── What still has to be attached ───────────────────────────────────────
 *
 * There is no scheduler in this codebase, so nothing calls this on a
 * timer yet. The nightly integrity workflow is the obvious caller and
 * would need a founder token to reach it; a CLI entry point alongside
 * `verify:ledger` would avoid that and is the recommended next step. Both
 * are noted rather than built, because adding a scheduler was explicitly
 * out of scope.
 */
export default async function alertRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/alerts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['alerts'],
        summary: 'Alerts that have been raised, newest first',
        description:
          'Each alert carries its own state — OPEN, ACKNOWLEDGED or RESOLVED — derived from ' +
          'the append-only records behind it, never from a mutable column. An acknowledgement ' +
          'names the founder who made it and when.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ status: AlertStatusSchema.optional() }),
        response: { 200: z.array(AlertDtoSchema) },
      },
    },
    async (request) => {
      const { status } = request.query;
      const alerts = await alertingService.listAlerts(status ? { status } : {});
      return alerts.map(toAlertDto);
    },
  );

  r.post(
    '/alerts/:id/acknowledge',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['alerts'],
        summary: 'Record that a founder has seen this alert',
        description:
          'Idempotent — acknowledging an already-acknowledged alert returns it unchanged. An ' +
          'alert that cannot be acknowledged shouts every night until it is ignored, which is ' +
          'worse than no alert at all.',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.string().uuid() }),
        response: { 200: AlertDtoSchema },
      },
    },
    async (request) => {
      const alert = await alertingService.acknowledge(request.params.id, request.user.founderId);
      return toAlertDto(alert);
    },
  );

  r.post(
    '/alerts/verification/check',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['alerts'],
        summary: 'Run the integrity check and raise, resolve or stay quiet',
        description:
          'Raises an alert for a failure that is not already known, resolves alerts whose ' +
          'failure has gone away, and deliberately says nothing about a failure already ' +
          'raised or acknowledged. The response distinguishes all three, so a clean run and ' +
          'a suppressed repeat can never be mistaken for each other.',
        security: [{ bearerAuth: [] }],
        response: { 200: VerificationCheckOutcomeDtoSchema },
      },
    },
    async () => toVerificationCheckOutcomeDto(await alertingService.checkVerification()),
  );
}
