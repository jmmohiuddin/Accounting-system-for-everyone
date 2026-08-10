import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentDto, FounderSummaryDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { DocumentList } from './document-list.js';

const {
  listDocumentsMock,
  uploadDocumentMock,
  archiveDocumentMock,
  downloadDocumentMock,
  listFoundersMock,
} = vi.hoisted(() => ({
  listDocumentsMock: vi.fn(),
  uploadDocumentMock: vi.fn(),
  archiveDocumentMock: vi.fn(),
  downloadDocumentMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    documentsApi: {
      listDocuments: listDocumentsMock,
      uploadDocument: uploadDocumentMock,
      archiveDocument: archiveDocumentMock,
      downloadDocument: downloadDocumentMock,
    },
    foundersApi: { listFounders: listFoundersMock },
  };
});
vi.mock('@/api/endpoints/documents.js', async () => {
  const actual = await vi.importActual<typeof import('@/api/endpoints/documents.js')>(
    '@/api/endpoints/documents.js',
  );
  return { ...actual, downloadDocument: downloadDocumentMock };
});

function doc(overrides: Partial<DocumentDto> = {}): DocumentDto {
  return {
    id: 'doc-1',
    originalFilename: 'contract.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 154_000,
    documentType: 'Contract',
    linkedEntityType: 'client',
    linkedEntityId: 'client-1',
    uploadedByFounderId: 'founder-1',
    versionOfDocumentId: null,
    archivedAt: null,
    createdAt: '2026-08-10T00:00:00.000Z',
    ...overrides,
  };
}

function founder(): FounderSummaryDto {
  return { id: 'founder-1', name: 'Maruf', mfaEnabled: false };
}

function renderList() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter>
          <DocumentList entityType="client" entityId="client-1" />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('DocumentList', () => {
  it('shows the empty state when no documents exist', async () => {
    listDocumentsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([founder()]);
    renderList();

    await waitFor(() => expect(screen.getByText('No documents yet.')).toBeInTheDocument());
  });

  it('lists a document with file/type/date/size/uploaded-by', async () => {
    listDocumentsMock.mockResolvedValue([doc()]);
    listFoundersMock.mockResolvedValue([founder()]);
    renderList();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeInTheDocument());
    expect(screen.getByText('Contract')).toBeInTheDocument();
    expect(screen.getByText('150.4 KB')).toBeInTheDocument();
    expect(screen.getByText('Maruf')).toBeInTheDocument();
  });

  it('uploading a document requires a type, then calls the API with the linked entity', async () => {
    listDocumentsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([doc()]);
    listFoundersMock.mockResolvedValue([founder()]);
    uploadDocumentMock.mockResolvedValue(doc());
    const user = userEvent.setup();
    renderList();

    await waitFor(() => expect(screen.getByText('No documents yet.')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Upload Document' }));

    const file = new File(['%PDF-1.4 fake bytes'], 'contract.pdf', { type: 'application/pdf' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, file);
    await user.type(screen.getByLabelText('Type'), 'Contract');
    await user.click(screen.getByRole('button', { name: 'Upload Document' }));

    await waitFor(() =>
      expect(uploadDocumentMock).toHaveBeenCalledWith({
        file,
        documentType: 'Contract',
        linkedEntityType: 'client',
        linkedEntityId: 'client-1',
      }),
    );
  });

  it('downloading a document calls downloadDocument with its id and filename', async () => {
    listDocumentsMock.mockResolvedValue([doc()]);
    listFoundersMock.mockResolvedValue([founder()]);
    downloadDocumentMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderList();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Download' }));

    await waitFor(() => expect(downloadDocumentMock).toHaveBeenCalledWith('doc-1', 'contract.pdf'));
  });

  it('archiving a document requires confirmation', async () => {
    listDocumentsMock.mockResolvedValue([doc()]);
    listFoundersMock.mockResolvedValue([founder()]);
    archiveDocumentMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderList();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(screen.getByText('Archive this document?')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(archiveDocumentMock).toHaveBeenCalledWith('doc-1'));
  });
});
