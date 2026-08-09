import { DealStatus } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toDealDto } from '../api-contracts/deal.js';
import { dealService } from '../services/deal-service/deal.service.js';
import { DealDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Deal endpoints (Client Management & Business Operations, founder
 * decisions 2026-07-31/2026-08-09). Controller responsibilities only —
 * every RULE lives in DealService. "One Client -> Many Deals -> Many
 * Invoices" — a Deal never posts to the ledger itself.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateDealBody = z.object({
  clientId: UuidString,
  title: z.string().min(1),
  description: z.string().optional(),
  totalValue: DecimalString,
  startDate: DateOnly.optional(),
  expectedDeliveryDate: DateOnly.optional(),
  paymentTerms: z.string().optional(),
  deliverables: z.string().optional(),
  includedFeatures: z.string().optional(),
  notes: z.string().optional(),
});

const UpdateDealBody = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  totalValue: DecimalString.optional(),
  startDate: DateOnly.optional(),
  expectedDeliveryDate: DateOnly.optional(),
  paymentTerms: z.string().optional(),
  deliverables: z.string().optional(),
  includedFeatures: z.string().optional(),
  notes: z.string().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'CANCELLED']).optional(),
});

export default async function dealRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/deals',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['deals'],
        summary: 'Create a Deal for a Client',
        security: [{ bearerAuth: [] }],
        body: CreateDealBody,
        response: { 201: DealDtoSchema },
      },
    },
    async (request, reply) => {
      const deal = await dealService.createDeal({
        clientId: request.body.clientId,
        title: request.body.title,
        description: request.body.description,
        totalValue: request.body.totalValue,
        startDate: request.body.startDate ? toUtcDate(request.body.startDate) : undefined,
        expectedDeliveryDate: request.body.expectedDeliveryDate
          ? toUtcDate(request.body.expectedDeliveryDate)
          : undefined,
        paymentTerms: request.body.paymentTerms,
        deliverables: request.body.deliverables,
        includedFeatures: request.body.includedFeatures,
        notes: request.body.notes,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toDealDto(deal));
    },
  );

  r.get(
    '/deals',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['deals'],
        summary: 'List Deals, optionally filtered by Client or status',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          clientId: UuidString.optional(),
          status: z.nativeEnum(DealStatus).optional(),
          includeArchived: z.coerce.boolean().optional(),
        }),
        response: { 200: z.array(DealDtoSchema) },
      },
    },
    async (request) => {
      const deals = await dealService.listDeals(request.query);
      return deals.map(toDealDto);
    },
  );

  r.get(
    '/deals/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['deals'],
        summary: 'Get one Deal',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: DealDtoSchema },
      },
    },
    async (request) => {
      const deal = await dealService.getDeal(request.params.id);
      return toDealDto(deal);
    },
  );

  r.patch(
    '/deals/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['deals'],
        summary: "Update a Deal's metadata (never COMPLETED here — use the dedicated action)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateDealBody,
        response: { 200: DealDtoSchema },
      },
    },
    async (request) => {
      const deal = await dealService.updateDeal(request.params.id, {
        ...request.body,
        startDate: request.body.startDate ? toUtcDate(request.body.startDate) : undefined,
        expectedDeliveryDate: request.body.expectedDeliveryDate
          ? toUtcDate(request.body.expectedDeliveryDate)
          : undefined,
      });
      return toDealDto(deal);
    },
  );

  r.post(
    '/deals/:id/complete',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['deals'],
        summary: 'Mark a Deal as Completed — sets completedAt once',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: DealDtoSchema },
      },
    },
    async (request) => {
      const deal = await dealService.markCompleted(request.params.id);
      return toDealDto(deal);
    },
  );

  r.post(
    '/deals/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['deals'],
        summary: 'Archive a Deal (soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await dealService.archiveDeal(request.params.id);
      return reply.status(204).send();
    },
  );
}
