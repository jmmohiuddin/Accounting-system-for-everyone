import type { Document } from '@prisma/client';

export interface UploadDocumentInput {
  buffer: Buffer;
  originalFilename: string;
  mimeType: string;
  documentType: string;
  linkedEntityType: string;
  linkedEntityId: string;
  uploadedByFounderId: string;
  /** DM-04 -- set only when this upload explicitly replaces an earlier
   * Document. No current UI writes this; the service accepts it so a
   * future version-history UI needs no migration. */
  versionOfDocumentId?: string;
}

export interface DocumentListFilter {
  linkedEntityType: string;
  linkedEntityId: string;
  includeArchived?: boolean;
}

export interface DocumentFile {
  buffer: Buffer;
  filename: string;
  mimeType: string;
}

/** The only part of `lib/document-storage.ts` that touches the real
 * filesystem — injected so `DocumentServiceImpl` is unit-testable without
 * ever writing to disk, the same reasoning every other service in this
 * codebase injects its repository/engine dependencies. Checksum
 * computation and file-type validation are pure functions with no I/O,
 * so `DocumentServiceImpl` calls those directly rather than through this
 * interface — mocking them would only hide the real validation logic a
 * test should actually exercise. */
export interface DocumentFileStorage {
  saveDocumentFile(documentId: string, originalFilename: string, buffer: Buffer): Promise<string>;
  readDocumentFile(storageKey: string): Promise<Buffer>;
}

/**
 * Documents Vault (Architecture §23, founder decision 2026-08-10). Files
 * live on local disk; this service is the only code path allowed to
 * touch `lib/document-storage.ts`. No entity-existence check on
 * `linkedEntityType`/`linkedEntityId` — same "acceptable at 2-user
 * scale" tradeoff `EntityTag` already established for the identical
 * polymorphic pattern, so this service stays fully generic and never
 * needs to know about any other module's repository.
 */
export interface DocumentService {
  uploadDocument(input: UploadDocumentInput): Promise<Document>;
  listDocuments(filter: DocumentListFilter): Promise<Document[]>;
  /** Throws NotFoundError when no such Document exists. */
  getDocument(id: string): Promise<Document>;
  /** Throws NotFoundError when no such Document exists (archived
   * Documents remain downloadable -- DM-05's 7-year retention would be
   * meaningless otherwise). */
  getDocumentFile(id: string): Promise<DocumentFile>;
  archiveDocument(id: string): Promise<void>;
}
