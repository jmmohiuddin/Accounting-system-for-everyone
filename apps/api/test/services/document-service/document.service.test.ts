import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Document } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { DocumentServiceImpl } from '../../../src/services/document-service/document.service.js';
import type { DocumentFileStorage } from '../../../src/services/document-service/types.js';
import type { DocumentRepository } from '../../../src/repositories/document-repository/types.js';

/**
 * Documents Vault (Architecture §23, founder decision 2026-08-10). No
 * live database and no real disk I/O needed here — `DocumentFileStorage`
 * is a fake in-memory map, exactly the same "inject the one I/O
 * boundary, fake it in tests" discipline every other service in this
 * codebase already uses for its repository/engine dependencies.
 */

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

class FakeDocumentRepo implements DocumentRepository {
  rows = new Map<string, Document>();
  async create(data: Parameters<DocumentRepository['create']>[0]) {
    const row: Document = {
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
      versionOfDocumentId: data.versionOfDocumentId ?? null,
      archivedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<DocumentRepository['findMany']>[0]) {
    return [...this.rows.values()].filter(
      (doc) =>
        doc.linkedEntityType === filter.linkedEntityType &&
        doc.linkedEntityId === filter.linkedEntityId &&
        (filter.includeArchived || !doc.archivedAt),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

function fakeStorage(): DocumentFileStorage & { saved: Map<string, Buffer> } {
  const saved = new Map<string, Buffer>();
  return {
    saved,
    saveDocumentFile: vi.fn(
      async (documentId: string, originalFilename: string, buffer: Buffer) => {
        const storageKey = `${documentId}.fake`;
        saved.set(storageKey, buffer);
        return storageKey;
      },
    ),
    readDocumentFile: vi.fn(async (storageKey: string) => {
      const buffer = saved.get(storageKey);
      if (!buffer) throw new Error(`no fake file for ${storageKey}`);
      return buffer;
    }),
  };
}

const CLIENT_ENTITY = { linkedEntityType: 'client', linkedEntityId: 'client-1' };

describe('DocumentServiceImpl', () => {
  let documents: FakeDocumentRepo;
  let storage: ReturnType<typeof fakeStorage>;
  let events: ReturnType<typeof fakeEvents>;
  let service: DocumentServiceImpl;

  beforeEach(() => {
    documents = new FakeDocumentRepo();
    storage = fakeStorage();
    events = fakeEvents();
    service = new DocumentServiceImpl(documents, storage, events);
  });

  describe('uploadDocument', () => {
    it('rejects a blank documentType', async () => {
      await expect(
        service.uploadDocument({
          buffer: Buffer.from('pdf bytes'),
          originalFilename: 'contract.pdf',
          mimeType: 'application/pdf',
          documentType: '   ',
          ...CLIENT_ENTITY,
          uploadedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a missing linked record', async () => {
      await expect(
        service.uploadDocument({
          buffer: Buffer.from('pdf bytes'),
          originalFilename: 'contract.pdf',
          mimeType: 'application/pdf',
          documentType: 'Contract',
          linkedEntityType: '',
          linkedEntityId: '',
          uploadedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects an empty file', async () => {
      await expect(
        service.uploadDocument({
          buffer: Buffer.alloc(0),
          originalFilename: 'contract.pdf',
          mimeType: 'application/pdf',
          documentType: 'Contract',
          ...CLIENT_ENTITY,
          uploadedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a file over the 10 MB limit', async () => {
      await expect(
        service.uploadDocument({
          buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
          originalFilename: 'contract.pdf',
          mimeType: 'application/pdf',
          documentType: 'Contract',
          ...CLIENT_ENTITY,
          uploadedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a disallowed file type', async () => {
      await expect(
        service.uploadDocument({
          buffer: Buffer.from('MZ...'),
          originalFilename: 'virus.exe',
          mimeType: 'application/x-msdownload',
          documentType: 'Contract',
          ...CLIENT_ENTITY,
          uploadedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('saves the file bytes via the injected storage, never touching real disk, and publishes document.uploaded', async () => {
      const buffer = Buffer.from('%PDF-1.4 fake contract bytes');
      const document = await service.uploadDocument({
        buffer,
        originalFilename: 'contract.pdf',
        mimeType: 'application/pdf',
        documentType: 'Contract',
        ...CLIENT_ENTITY,
        uploadedByFounderId: 'founder-1',
      });

      expect(document.originalFilename).toBe('contract.pdf');
      expect(document.sizeBytes).toBe(buffer.byteLength);
      expect(document.fileChecksum).toMatch(/^[0-9a-f]{64}$/);
      expect(storage.saved.get(document.storageKey)?.equals(buffer)).toBe(true);
      expect(events.events.map((e) => e.eventType)).toContain('document.uploaded');
    });
  });

  describe('listDocuments / getDocument', () => {
    it('getDocument throws NotFoundError for an unknown id', async () => {
      await expect(service.getDocument('missing')).rejects.toThrow(NotFoundError);
    });

    it('listDocuments filters by the linked entity and excludes archived by default', async () => {
      const first = await service.uploadDocument({
        buffer: Buffer.from('one'),
        originalFilename: 'a.pdf',
        mimeType: 'application/pdf',
        documentType: 'Contract',
        ...CLIENT_ENTITY,
        uploadedByFounderId: 'founder-1',
      });
      await service.uploadDocument({
        buffer: Buffer.from('two'),
        originalFilename: 'b.pdf',
        mimeType: 'application/pdf',
        documentType: 'Receipt',
        linkedEntityType: 'client',
        linkedEntityId: 'client-2',
        uploadedByFounderId: 'founder-1',
      });

      const results = await service.listDocuments(CLIENT_ENTITY);
      expect(results).toHaveLength(1);
      expect(results[0]!.id).toBe(first.id);

      await service.archiveDocument(first.id);
      expect(await service.listDocuments(CLIENT_ENTITY)).toHaveLength(0);
      expect(await service.listDocuments({ ...CLIENT_ENTITY, includeArchived: true })).toHaveLength(
        1,
      );
    });
  });

  describe('getDocumentFile', () => {
    it('throws NotFoundError for an unknown id', async () => {
      await expect(service.getDocumentFile('missing')).rejects.toThrow(NotFoundError);
    });

    it('returns the original bytes via the injected storage', async () => {
      const buffer = Buffer.from('the actual file content');
      const document = await service.uploadDocument({
        buffer,
        originalFilename: 'contract.pdf',
        mimeType: 'application/pdf',
        documentType: 'Contract',
        ...CLIENT_ENTITY,
        uploadedByFounderId: 'founder-1',
      });

      const file = await service.getDocumentFile(document.id);
      expect(file.buffer.equals(buffer)).toBe(true);
      expect(file.filename).toBe('contract.pdf');
      expect(file.mimeType).toBe('application/pdf');
    });

    it('remains downloadable after archiving (DM-05: 7-year retention)', async () => {
      const buffer = Buffer.from('archived but retained');
      const document = await service.uploadDocument({
        buffer,
        originalFilename: 'contract.pdf',
        mimeType: 'application/pdf',
        documentType: 'Contract',
        ...CLIENT_ENTITY,
        uploadedByFounderId: 'founder-1',
      });
      await service.archiveDocument(document.id);

      const file = await service.getDocumentFile(document.id);
      expect(file.buffer.equals(buffer)).toBe(true);
    });
  });

  describe('archiveDocument', () => {
    it('throws NotFoundError for an unknown id', async () => {
      await expect(service.archiveDocument('missing')).rejects.toThrow(NotFoundError);
    });

    it('archives and publishes document.archived', async () => {
      const document = await service.uploadDocument({
        buffer: Buffer.from('bytes'),
        originalFilename: 'contract.pdf',
        mimeType: 'application/pdf',
        documentType: 'Contract',
        ...CLIENT_ENTITY,
        uploadedByFounderId: 'founder-1',
      });
      await service.archiveDocument(document.id);
      const archived = await documents.findById(document.id);
      expect(archived!.archivedAt).not.toBeNull();
      expect(events.events.map((e) => e.eventType)).toContain('document.archived');
    });
  });
});
