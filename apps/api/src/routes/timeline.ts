import { JournalEntryType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toTimelineEntryDto } from '../api-contracts/timeline.js';
import { timelineService } from '../services/timeline-service/timeline.service.js';
import {
  PaginationQuery,
  TimelineEntryDtoSchema,
  UuidString,
  paginatedSchema,
} from './shared-schemas.js';

export default async function timelineRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/timeline',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['timeline'],
        summary: 'Plain-language activity feed (TL-08 sweep entries suppressed)',
        security: [{ bearerAuth: [] }],
        querystring: PaginationQuery.extend({
          founderId: UuidString.optional(),
          entryType: z.nativeEnum(JournalEntryType).optional(),
          moneyAccountId: UuidString.optional(),
          dateFrom: z.coerce.date().optional(),
          dateTo: z.coerce.date().optional(),
        }),
        response: { 200: paginatedSchema(TimelineEntryDtoSchema) },
      },
    },
    async (request) => {
      const { limit, cursor, ...filters } = request.query;
      const page = await timelineService.getFeed(filters, { limit, cursor });
      return { items: page.items.map(toTimelineEntryDto), nextCursor: page.nextCursor };
    },
  );
}
