import type { Document } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import {
  computeChecksum,
  MAX_FILE_SIZE_BYTES,
  readDocumentFile,
  saveDocumentFile,
  validateFileType,
} from '../../lib/document-storage.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { documentRepository } from '../../repositories/document-repository/document.repository.js';
import type { DocumentRepository } from '../../repositories/document-repository/types.js';
import type {
  DocumentFile,
  DocumentFileStorage,
  DocumentListFilter,
  DocumentService,
  UploadDocumentInput,
} from './types.js';

const nodeDocumentFileStorage: DocumentFileStorage = { saveDocumentFile, readDocumentFile };

export class DocumentServiceImpl implements DocumentService {
  constructor(
    private readonly documents: DocumentRepository = documentRepository,
    private readonly storage: DocumentFileStorage = nodeDocumentFileStorage,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async uploadDocument(input: UploadDocumentInput): Promise<Document> {
    if (!input.documentType.trim()) {
      throw new ValidationError('A document type is required');
    }
    if (!input.linkedEntityType.trim() || !input.linkedEntityId.trim()) {
      throw new ValidationError('A document must be linked to a record');
    }
    if (input.buffer.byteLength === 0) {
      throw new ValidationError('The uploaded file is empty');
    }
    if (input.buffer.byteLength > MAX_FILE_SIZE_BYTES) {
      throw new ValidationError('File exceeds the 10 MB limit');
    }
    validateFileType(input.originalFilename, input.mimeType);

    const id = generateId();
    const fileChecksum = computeChecksum(input.buffer);
    const storageKey = await this.storage.saveDocumentFile(
      id,
      input.originalFilename,
      input.buffer,
    );

    const document = await this.documents.create({
      id,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.byteLength,
      storageKey,
      fileChecksum,
      documentType: input.documentType,
      linkedEntityType: input.linkedEntityType,
      linkedEntityId: input.linkedEntityId,
      uploadedByFounderId: input.uploadedByFounderId,
      versionOfDocumentId: input.versionOfDocumentId,
    });

    this.events.publish(
      createEvent('document.uploaded', {
        documentId: document.id,
        linkedEntityType: document.linkedEntityType,
        linkedEntityId: document.linkedEntityId,
        uploadedByFounderId: input.uploadedByFounderId,
      }),
    );

    return document;
  }

  async listDocuments(filter: DocumentListFilter): Promise<Document[]> {
    return this.documents.findMany(filter);
  }

  async getDocument(id: string): Promise<Document> {
    const document = await this.documents.findById(id);
    if (!document) {
      throw new NotFoundError(`Document ${id} does not exist`);
    }
    return document;
  }

  async getDocumentFile(id: string): Promise<DocumentFile> {
    const document = await this.getDocument(id);
    const buffer = await this.storage.readDocumentFile(document.storageKey);
    return { buffer, filename: document.originalFilename, mimeType: document.mimeType };
  }

  async archiveDocument(id: string): Promise<void> {
    const document = await this.getDocument(id);
    await this.documents.archive(document.id);
    this.events.publish(createEvent('document.archived', { documentId: document.id }));
  }
}

export const documentService = new DocumentServiceImpl();
