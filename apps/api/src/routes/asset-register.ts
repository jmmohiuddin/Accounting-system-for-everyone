import { AssetCategory } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toAssetDto } from '../api-contracts/asset-register.js';
import { assetRegisterService } from '../services/asset-register-service/asset-register.service.js';
import { AssetDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Company Asset Register endpoints (Architecture §13, founder decisions
 * 2026-07-27). Controller responsibilities only — every RULE (the
 * atomic acquire-plus-journal write, the atomic dispose-plus-journal
 * write, the once-only disposal guard, category-is-metadata) lives in
 * AssetRegisterService.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');
const NonNegativeDecimalString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Expected a non-negative decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateAssetBody = z.object({
  name: z.string().min(1),
  category: z.nativeEnum(AssetCategory),
  purchaseDate: DateOnly.optional(),
  cost: DecimalString,
  moneyAccountId: UuidString,
  notes: z.string().optional(),
});

const UpdateAssetBody = z.object({
  name: z.string().min(1).optional(),
  category: z.nativeEnum(AssetCategory).optional(),
  notes: z.string().optional(),
  status: z.enum(['IN_USE', 'IDLE']).optional(),
});

const DisposeAssetBody = z.object({
  disposalProceeds: NonNegativeDecimalString,
  moneyAccountId: UuidString.optional(),
  targetStatus: z.enum(['SOLD', 'DISPOSED']),
  entryDate: DateOnly.optional(),
});

export default async function assetRegisterRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/assets',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'Acquire an Asset — atomically posts its ASSET_CONVERSION journal entry (AS-01/AS-02)',
        security: [{ bearerAuth: [] }],
        body: CreateAssetBody,
        response: { 201: AssetDtoSchema },
      },
    },
    async (request, reply) => {
      const asset = await assetRegisterService.acquireAsset({
        name: request.body.name,
        category: request.body.category,
        purchaseDate: request.body.purchaseDate ? toUtcDate(request.body.purchaseDate) : undefined,
        cost: request.body.cost,
        moneyAccountId: request.body.moneyAccountId,
        notes: request.body.notes,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toAssetDto(asset));
    },
  );

  r.get(
    '/assets',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'List assets — searchable by tag (Architecture §13.5), category, and status',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          category: z.nativeEnum(AssetCategory).optional(),
          status: z.enum(['IN_USE', 'IDLE', 'SOLD', 'DISPOSED']).optional(),
          tagId: UuidString.optional(),
        }),
        response: { 200: z.array(AssetDtoSchema) },
      },
    },
    async (request) => {
      const assets = await assetRegisterService.listAssets(request.query);
      return assets.map(toAssetDto);
    },
  );

  r.get(
    '/assets/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'Get one Asset',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: AssetDtoSchema },
      },
    },
    async (request) => {
      const asset = await assetRegisterService.getAsset(request.params.id);
      return toAssetDto(asset);
    },
  );

  r.patch(
    '/assets/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          "Update an Asset's name/category/notes/status (IN_USE<->IDLE only — disposing is a separate action)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateAssetBody,
        response: { 200: AssetDtoSchema },
      },
    },
    async (request) => {
      const asset = await assetRegisterService.updateAsset(request.params.id, request.body);
      return toAssetDto(asset);
    },
  );

  r.post(
    '/assets/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary: 'Archive an Asset (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await assetRegisterService.archiveAsset(request.params.id);
      return reply.status(204).send();
    },
  );

  r.post(
    '/assets/:id/dispose',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['asset-register'],
        summary:
          'Dispose an Asset (AS-05) — atomically posts its ASSET_DISPOSAL journal entry; each asset can only be disposed once',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: DisposeAssetBody,
        response: { 200: AssetDtoSchema },
      },
    },
    async (request) => {
      const asset = await assetRegisterService.disposeAsset({
        assetId: request.params.id,
        disposalProceeds: request.body.disposalProceeds,
        moneyAccountId: request.body.moneyAccountId,
        targetStatus: request.body.targetStatus,
        disposedByFounderId: request.user.founderId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
      });
      return toAssetDto(asset);
    },
  );
}
