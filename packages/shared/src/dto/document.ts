import type { IsoDateString } from '../common.js';

/** Documents Vault (Architecture §23, founder decision 2026-08-10). Files
 * live on local disk on the server; only metadata crosses the API
 * boundary — the physical storage path is never exposed to the frontend,
 * which reaches the file only through the authenticated download
 * endpoint. `linkedEntityType`/`linkedEntityId` is the same polymorphic
 * pattern `EntityTag` already uses. */

export interface DocumentDto {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  documentType: string;
  linkedEntityType: string;
  linkedEntityId: string;
  uploadedByFounderId: string;
  versionOfDocumentId: string | null;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

/** The non-file multipart fields a founder submits alongside the upload. */
export interface UploadDocumentFieldsDto {
  documentType: string;
  linkedEntityType: string;
  linkedEntityId: string;
}
