import type { Document } from '@prisma/client';

export interface CreateDocumentData {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  fileChecksum: string;
  documentType: string;
  linkedEntityType: string;
  linkedEntityId: string;
  uploadedByFounderId: string;
  versionOfDocumentId?: string;
}

export interface DocumentListFilter {
  linkedEntityType: string;
  linkedEntityId: string;
  /** Defaults to false -- archived documents excluded unless explicitly requested. */
  includeArchived?: boolean;
}

/**
 * Persistence for the Documents Vault aggregate (Architecture §23,
 * founder decision 2026-08-10). Metadata only — the actual file bytes
 * live on local disk (`lib/document-storage.ts`), never in this table.
 */
export interface DocumentRepository {
  create(data: CreateDocumentData): Promise<Document>;
  findMany(filter: DocumentListFilter): Promise<Document[]>;
  findById(id: string): Promise<Document | null>;
  archive(id: string): Promise<void>;
}
