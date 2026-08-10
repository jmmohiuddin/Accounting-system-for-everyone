import type { Document } from '@prisma/client';
import type { DocumentDto } from '@nfos/shared';
import { toIsoString } from './common.js';

export function toDocumentDto(document: Document): DocumentDto {
  return {
    id: document.id,
    originalFilename: document.originalFilename,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    documentType: document.documentType,
    linkedEntityType: document.linkedEntityType,
    linkedEntityId: document.linkedEntityId,
    uploadedByFounderId: document.uploadedByFounderId,
    versionOfDocumentId: document.versionOfDocumentId,
    archivedAt: document.archivedAt ? toIsoString(document.archivedAt) : null,
    createdAt: toIsoString(document.createdAt),
  };
}
