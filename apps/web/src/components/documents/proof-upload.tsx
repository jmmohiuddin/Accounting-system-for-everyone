import { useRef } from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';

const ACCEPTED_EXTENSIONS = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv';

export interface ProofUploadProps {
  value: File | null;
  onChange: (file: File | null) => void;
  label?: string;
}

/**
 * A small "attach a photo/receipt" control for forms that create a
 * transaction (a Receipt, an Office Expense, money added to an account) —
 * the founder's 2026-08-12 direction that proof should be attachable in
 * the same place the transaction is entered, not a separate step
 * afterward.
 *
 * Deliberately does not upload anything itself: it only holds the picked
 * File, so the parent form can create the transaction first (getting a
 * real id to attach the document to) and upload second — see
 * RecordReceiptDialog/CreateOfficeExpenseDialog for the pattern. The file
 * is optional everywhere it's used; a failed upload must never block or
 * undo an already-successful financial entry.
 */
export function ProofUpload({ value, onChange, label = 'Proof (optional)' }: ProofUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-input px-3 py-2 text-sm">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{value.name}</span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            aria-label="Remove attached file"
            onClick={() => onChange(null)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="w-full justify-start text-muted-foreground"
          onClick={() => inputRef.current?.click()}
        >
          <Paperclip className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Attach a photo or file
        </Button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_EXTENSIONS}
        className="hidden"
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
    </div>
  );
}
