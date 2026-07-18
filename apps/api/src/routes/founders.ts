import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toFounderProfileDto, toFounderSummaryDto } from '../api-contracts/founder.js';
import { founderService } from '../services/founder-service/founder.service.js';
import { FounderProfileDtoSchema, FounderSummaryDtoSchema, UuidString } from './shared-schemas.js';

export default async function founderRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/founders',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['founders'],
        summary: 'List both founders',
        security: [{ bearerAuth: [] }],
        response: { 200: z.array(FounderSummaryDtoSchema) },
      },
    },
    async () => {
      const founders = await founderService.listFounders();
      return founders.map(toFounderSummaryDto);
    },
  );

  r.get(
    '/founders/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['founders'],
        summary: 'One founder by id',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: FounderSummaryDtoSchema },
      },
    },
    async (request) => {
      return toFounderSummaryDto(await founderService.getFounderById(request.params.id));
    },
  );

  r.get(
    '/founders/:id/profile',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['founders'],
        summary: "A founder's equity profile (Capital, Profit Share, total)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: FounderProfileDtoSchema },
      },
    },
    async (request) => {
      return toFounderProfileDto(await founderService.getFounderProfile(request.params.id));
    },
  );
}
