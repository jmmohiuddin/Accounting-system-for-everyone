import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { UploadCloud } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { useUploadDocument } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';
import { cn } from '@/lib/utils.js';

const ACCEPTED_EXTENSIONS = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv';

export interface UploadDocumentDialogProps {
  linkedEntityType: string;
  linkedEntityId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Drag-and-drop or click-to-browse only (founder decision 2026-08-10) —
 * no email-in, no mobile camera capture in V1. Every upload must select
 * its linked record up front (already fixed by the caller's own
 * `linkedEntityType`/`linkedEntityId` props) — there is no separate
 * unclassified-uploads inbox. */
export function UploadDocumentDialog({
  linkedEntityType,
  linkedEntityId,
  open,
  onOpenChange,
}: UploadDocumentDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mutation = useUploadDocument();
  const notify = useNotify();

  function reset() {
    setFile(null);
    setDocumentType('');
    setDragActive(false);
    mutation.reset();
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped) setFile(dropped);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    mutation.mutate(
      { file, documentType, linkedEntityType, linkedEntityId },
      {
        onSuccess: () => {
          notify.notifySuccess('Document uploaded', `${file.name} was saved.`);
          reset();
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Upload Document</DialogTitle>
            <DialogDescription>
              PDF, JPG, PNG, WEBP, DOC/DOCX, XLS/XLSX, or CSV — up to 10 MB.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={cn(
                'flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center cursor-pointer transition-colors',
                dragActive ? 'border-primary bg-muted' : 'border-border hover:bg-muted/50',
              )}
            >
              <UploadCloud className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
              {file ? (
                <p className="text-sm font-medium text-foreground">{file.name}</p>
              ) : (
                <>
                  <p className="text-sm font-medium text-foreground">
                    Drag & drop a file here, or click to browse
                  </p>
                  <p className="text-xs text-muted-foreground">
                    PDF, JPG, PNG, WEBP, DOC/DOCX, XLS/XLSX, CSV
                  </p>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_EXTENSIONS}
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="document-type">Type</Label>
              <Input
                id="document-type"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                placeholder="e.g. Contract, Receipt, ID Copy"
                required
              />
            </div>

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't upload this document</AlertTitle>
                <AlertDescription>
                  {mutation.error instanceof ApiError
                    ? mutation.error.message
                    : 'Something went wrong.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!file || mutation.isPending}>
              {mutation.isPending ? 'Uploading…' : 'Upload Document'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
