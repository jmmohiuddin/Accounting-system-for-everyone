import type { Document } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateDocumentData, DocumentListFilter, DocumentRepository } from './types.js';

export class PrismaDocumentRepository implements DocumentRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateDocumentData): Promise<Document> {
    return this.db.document.create({
      data: {
        id: data.id,
        originalFilename: data.originalFilename,
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        storageKey: data.storageKey,
        fileChecksum: data.fileChecksum,
        documentType: data.documentType,
        linkedEntityType: data.linkedEntityType,
        linkedEntityId: data.linkedEntityId,
        uploadedByFounderId: data.uploadedByFounderId,
        versionOfDocumentId: data.versionOfDocumentId,
      },
    });
  }

  async findMany(filter: DocumentListFilter): Promise<Document[]> {
    return this.db.document.findMany({
      where: {
        linkedEntityType: filter.linkedEntityType,
        linkedEntityId: filter.linkedEntityId,
        ...(filter.includeArchived ? {} : { archivedAt: null }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string): Promise<Document | null> {
    return this.db.document.findUnique({ where: { id } });
  }

  async archive(id: string): Promise<void> {
    await this.db.document.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const documentRepository = new PrismaDocumentRepository();
