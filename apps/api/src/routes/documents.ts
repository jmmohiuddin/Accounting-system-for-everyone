import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ValidationError } from '../errors/AppError.js';
import { toDocumentDto } from '../api-contracts/document.js';
import { documentService } from '../services/document-service/document.service.js';
import { DocumentDtoSchema, UuidString } from './shared-schemas.js';

/**
 * Documents Vault endpoints (Architecture §23, founder decision
 * 2026-08-10). Controller responsibilities only — every rule lives in
 * `DocumentService`. Files live on local disk; the physical storage path
 * never leaves the server — `/documents/:id/download` is the only way a
 * founder ever reaches the bytes, always behind `requireFounder`, same
 * as every other route in this system (no per-document permission model
 * — Architecture SEC-01: two founders, identical full access).
 */

const ListDocumentsQuery = z.object({
  linkedEntityType: z.string().min(1),
  linkedEntityId: UuidString,
  includeArchived: z.coerce.boolean().optional(),
});

const UploadDocumentFields = z.object({
  documentType: z.string().min(1),
  linkedEntityType: z.string().min(1),
  linkedEntityId: UuidString,
});

export default async function documentRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/documents',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['documents'],
        summary: 'Upload a document and attach it to a record',
        security: [{ bearerAuth: [] }],
        response: { 201: DocumentDtoSchema },
      },
    },
    async (request, reply) => {
      let fileBuffer: Buffer | null = null;
      let originalFilename: string | null = null;
      let mimeType: string | null = null;
      const fields: Record<string, string> = {};

      for await (const part of request.parts({
        limits: { fileSize: 10 * 1024 * 1024, files: 1 },
      })) {
        if (part.type === 'file') {
          originalFilename = part.filename;
          mimeType = part.mimetype;
          fileBuffer = await part.toBuffer();
        } else {
          fields[part.fieldname] = part.value as string;
        }
      }

      if (!fileBuffer || !originalFilename || !mimeType) {
        throw new ValidationError('A file is required');
      }
      const parsedFields = UploadDocumentFields.parse(fields);

      const document = await documentService.uploadDocument({
        buffer: fileBuffer,
        originalFilename,
        mimeType,
        documentType: parsedFields.documentType,
        linkedEntityType: parsedFields.linkedEntityType,
        linkedEntityId: parsedFields.linkedEntityId,
        uploadedByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toDocumentDto(document));
    },
  );

  r.get(
    '/documents',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['documents'],
        summary: 'List documents attached to a record',
        security: [{ bearerAuth: [] }],
        querystring: ListDocumentsQuery,
        response: { 200: z.array(DocumentDtoSchema) },
      },
    },
    async (request) => {
      const documents = await documentService.listDocuments(request.query);
      return documents.map(toDocumentDto);
    },
  );

  r.get(
    '/documents/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['documents'],
        summary: 'Get one document',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: DocumentDtoSchema },
      },
    },
    async (request) => {
      const document = await documentService.getDocument(request.params.id);
      return toDocumentDto(document);
    },
  );

  r.get(
    '/documents/:id/download',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['documents'],
        summary: 'Download the original file (archived documents remain downloadable)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
      },
    },
    async (request, reply) => {
      const file = await documentService.getDocumentFile(request.params.id);
      return reply
        .header('Content-Type', file.mimeType)
        .header(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(file.filename)}"`,
        )
        .send(file.buffer);
    },
  );

  r.post(
    '/documents/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['documents'],
        summary: 'Archive a document (soft-delete, never hard-deleted — DM-05)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await documentService.archiveDocument(request.params.id);
      return reply.status(204).send();
    },
  );
}
