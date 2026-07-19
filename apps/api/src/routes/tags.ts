import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toEntityTagDto, toTagDto } from '../api-contracts/tag.js';
import { tagService } from '../services/tag-service/tag.service.js';
import { EntityTagDtoSchema, TagDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Generic tag routes (Architecture §20). The `/tags/entities/*` group is
 * deliberately entity-agnostic — `entityType` is a path/body string, never
 * a fixed union — so a future module (Company Asset Register, Documents
 * Vault, Client/Vendor Due, ...) never needs a new route file to become
 * taggable; it just calls these with its own entityType.
 */
export default async function tagRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/tags',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'List the tag vocabulary',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ includeArchived: z.coerce.boolean().optional() }),
        response: { 200: z.array(TagDtoSchema) },
      },
    },
    async (request) => {
      const tags = await tagService.list(request.query.includeArchived ?? false);
      return tags.map(toTagDto);
    },
  );

  r.post(
    '/tags',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'Create a tag',
        security: [{ bearerAuth: [] }],
        body: z.object({ name: z.string().min(1).max(100) }),
        response: { 201: TagDtoSchema },
      },
    },
    async (request, reply) => {
      const tag = await tagService.create(request.body);
      return reply.status(201).send(toTagDto(tag));
    },
  );

  r.get(
    '/tags/entities/:entityType/:entityId',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'Every tag attachment for one entity (any entityType), tag details included',
        security: [{ bearerAuth: [] }],
        params: z.object({ entityType: z.string().min(1), entityId: UuidString }),
        response: { 200: z.array(EntityTagDtoSchema) },
      },
    },
    async (request) => {
      const attachments = await tagService.listAttachmentsForEntity(
        request.params.entityType,
        request.params.entityId,
      );
      return attachments.map(toEntityTagDto);
    },
  );

  r.post(
    '/tags/entities',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'Attach a tag to any entity (generic — any entityType)',
        security: [{ bearerAuth: [] }],
        body: z.object({
          tagId: UuidString,
          entityType: z.string().min(1).max(50),
          entityId: UuidString,
        }),
        response: { 201: EntityTagDtoSchema },
      },
    },
    async (request, reply) => {
      const attachment = await tagService.attach(request.body);
      return reply.status(201).send(toEntityTagDto(attachment));
    },
  );

  r.delete(
    '/tags/entities/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'Detach a tag from whatever entity it was attached to',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await tagService.detach(request.params.id);
      return reply.status(204).send(null);
    },
  );

  r.get(
    '/tags/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'One tag',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: TagDtoSchema },
      },
    },
    async (request) => {
      return toTagDto(await tagService.getById(request.params.id));
    },
  );

  r.patch(
    '/tags/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'Rename a tag',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({ name: z.string().min(1).max(100) }),
        response: { 200: TagDtoSchema },
      },
    },
    async (request) => {
      return toTagDto(await tagService.rename(request.params.id, request.body));
    },
  );

  r.post(
    '/tags/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['tags'],
        summary: 'Archive a tag (soft delete, DL-01) — existing attachments are untouched',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      await tagService.archive(request.params.id);
      return reply.status(204).send(null);
    },
  );
}
