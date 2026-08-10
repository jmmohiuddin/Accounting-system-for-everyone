import { useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import type { DocumentDto } from '@nfos/shared';
import { useArchiveDocument, useDocuments, useFounders } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatFileSize } from '@/lib/format-file-size.js';
import { downloadDocument } from '@/api/endpoints/documents.js';
import { UploadDocumentDialog } from './upload-document-dialog.js';
import { useNotify } from '@/providers';

export interface DocumentListProps {
  entityType: string;
  entityId: string;
}

function DocumentsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Documents">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

/**
 * The generic, reusable Documents section (Architecture §23, founder
 * decision 2026-08-10) — drop into any entity detail page by passing that
 * entity's own `entityType`/`entityId`, exactly like `EntityTagPicker`
 * does for Tags. A small, clean section, never a giant document-
 * management dashboard: one primary action (Upload Document), a plain
 * table, no charts, no search.
 */
export function DocumentList({ entityType, entityId }: DocumentListProps) {
  const { data, isLoading, isError, error } = useDocuments({
    linkedEntityType: entityType,
    linkedEntityId: entityId,
  });
  const founders = useFounders();
  const archiveMutation = useArchiveDocument();
  const notify = useNotify();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<DocumentDto | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const founderNameById = new Map((founders.data ?? []).map((f) => [f.id, f.name]));
  const hasAnyDocuments = (data?.length ?? 0) > 0;

  async function handleDownload(doc: DocumentDto) {
    setDownloadingId(doc.id);
    try {
      await downloadDocument(doc.id, doc.originalFilename);
    } catch {
      notify.notifyError('Download failed', 'Could not download this document.');
    } finally {
      setDownloadingId(null);
    }
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    archiveMutation.mutate(archiveTarget.id, {
      onSuccess: () => {
        notify.notifySuccess('Document archived', `${archiveTarget.originalFilename} removed.`);
        setArchiveTarget(null);
      },
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-foreground">Documents</h2>
        <Button size="sm" onClick={() => setUploadOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Upload Document
        </Button>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DocumentsSkeleton />}
      >
        {!hasAnyDocuments && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border py-10 text-center">
            <FileText className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">No documents yet.</p>
          </div>
        )}
        {hasAnyDocuments && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>File</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Uploaded By</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((doc) => (
                <TableRow key={doc.id}>
                  <TableCell className="font-medium">{doc.originalFilename}</TableCell>
                  <TableCell className="text-muted-foreground">{doc.documentType}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(doc.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatFileSize(doc.sizeBytes)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {founderNameById.get(doc.uploadedByFounderId) ?? '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleDownload(doc)}
                        disabled={downloadingId === doc.id}
                      >
                        {downloadingId === doc.id ? 'Downloading…' : 'Download'}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setArchiveTarget(doc)}>
                        Archive
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      <UploadDocumentDialog
        linkedEntityType={entityType}
        linkedEntityId={entityId}
        open={uploadOpen}
        onOpenChange={setUploadOpen}
      />

      <ConfirmDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        title="Archive this document?"
        description={
          archiveTarget
            ? `"${archiveTarget.originalFilename}" will no longer appear in the list. It is kept, never deleted.`
            : ''
        }
        confirmLabel="Archive"
        destructive
        onConfirm={handleConfirmArchive}
        loading={archiveMutation.isPending}
      />
    </div>
  );
}
