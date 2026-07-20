import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toAuditEventDto } from '../api-contracts/audit-event.js';
import { auditTrailService } from '../services/audit-trail-service/audit-trail.service.js';
import {
  AuditEventDtoSchema,
  PaginationQuery,
  UuidString,
  paginatedSchema,
} from './shared-schemas.js';

/**
 * Audit Trail read API (Architecture §22 AT-05 "Trace" — three taps,
 * always: a number/entry -> its journal entry -> its audit events).
 * Read-only by design: the ONLY way a row ever enters `audit_events` is
 * the audit-chain event-bus subscriber (events/audit-chain.subscriber.ts)
 * reacting to a real domain event — there is no POST/PUT/DELETE here, and
 * there never should be; a write endpoint would defeat the entire point
 * of a tamper-evident log.
 */
export default async function auditEventRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/audit-events',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['audit-events'],
        summary: 'List audit trail events, newest first — filterable by entity/type/founder',
        security: [{ bearerAuth: [] }],
        querystring: PaginationQuery.extend({
          entityType: z.string().optional(),
          entityId: UuidString.optional(),
          eventType: z.string().optional(),
          founderId: UuidString.optional(),
        }),
        response: { 200: paginatedSchema(AuditEventDtoSchema) },
      },
    },
    async (request) => {
      const { limit, cursor, ...filters } = request.query;
      const { events, nextCursor } = await auditTrailService.list(filters, { limit, cursor });
      return { items: events.map(toAuditEventDto), nextCursor };
    },
  );

  r.get(
    '/audit-events/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['audit-events'],
        summary: 'One audit event by id',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AuditEventDtoSchema },
      },
    },
    async (request) => {
      return toAuditEventDto(await auditTrailService.getById(request.params.id));
    },
  );

  r.get(
    '/audit-events/trace/:entityType/:entityId',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['audit-events'],
        summary: 'Trace (AT-05) — every audit event recorded for one entity, any entityType',
        security: [{ bearerAuth: [] }],
        params: z.object({ entityType: z.string().min(1), entityId: UuidString }),
        response: { 200: z.array(AuditEventDtoSchema) },
      },
    },
    async (request) => {
      const events = await auditTrailService.listForEntity(
        request.params.entityType,
        request.params.entityId,
      );
      return events.map(toAuditEventDto);
    },
  );
}
