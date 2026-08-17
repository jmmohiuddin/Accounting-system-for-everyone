import { Camera, FileText, Loader2, Paperclip, Upload, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyNote } from '@/components/ui/empty-note';
import {
  containerQueryRoot,
  focusRing,
  microFeedback,
  resolveInteractivity,
  stateChange,
  type ControlStateProps,
} from '@/components/ui/component-state';

/**
 * Capture Dropzone — Document 8 §6.3.
 *
 * Attaching proof to an action or a bill. **Drag, click and camera on
 * mobile. Never hover-only.**
 *
 * ── Three real paths, none of them the only one ─────────────────────────
 *
 * Drag-and-drop is an enhancement layered on top of a control that is
 * already complete without it. There are two visible, keyboard-reachable
 * 44px buttons at all times:
 *
 * - **Choose a file** — a `<label>` wrapping a visually-hidden
 *   `<input type="file">`, which is the one file-picker pattern that keeps
 *   native keyboard, screen-reader and mobile behaviour instead of
 *   reimplementing it.
 * - **Take a photo** — a second input carrying `capture="environment"`.
 *   §15 is explicit that the Record flow is designed at 390px first, and
 *   UX-09 that receipt capture is phone-first: a founder standing in a shop
 *   should not have to find "browse" and then "camera" in a file picker.
 *   Desktop browsers ignore `capture` and fall back to the picker, so the
 *   button is never hidden — hiding it behind a media query would make the
 *   primary path invisible on any device that lies about being touch.
 *
 * Nothing here is reachable only by hovering (A-05). The drop target's
 * highlight is feedback, never an affordance.
 *
 * ── Read-only vs disabled (§6.4) ────────────────────────────────────────
 *
 * - `readOnly` — a Viewer. The attached proof is listed at FULL contrast
 *   with its filenames legible and each item openable, and the drop target
 *   and both buttons are ABSENT. A Viewer looking at a bill needs to see
 *   the receipt; they simply have no business replacing it.
 * - `disabled` — "not right now": the period is locked, or the entry is
 *   awaiting approval. The controls are still there, dimmed, and the
 *   caller should say why via `disabledReason`.
 *
 * The difference matters most here of all: a Viewer shown a greyed-out
 * dropzone concludes the receipt failed to upload.
 */
export interface CapturedFile {
  id: string;
  /** Filename as the user will recognise it. */
  name: string;
  /** Display-ready size string from the caller — never computed here. */
  sizeLabel?: string;
  /** `uploading` shows a spinner and the word; `failed` shows `errorText`. */
  status?: 'attached' | 'uploading' | 'failed';
  /** Plain-language failure for this one file (§11.2). */
  errorText?: string;
  /** Opens the proof. Omit and the row renders as text. */
  onOpen?: () => void;
}

export interface CaptureDropzoneProps extends ControlStateProps {
  /** Visible heading and accessible name — "Attach the receipt". Required. */
  label: string;
  /** What will be attached and why it matters. Rendered, always. */
  description?: string;
  /** `accept` for both inputs. Defaults to images and PDFs. */
  accept?: string;
  multiple?: boolean;
  files?: CapturedFile[];
  onFilesSelected: (files: File[]) => void;
  onRemove?: (id: string) => void;
  /** Plain-language reason the controls are dimmed. Rendered, not a tooltip. */
  disabledReason?: string;
  className?: string;
}

export function CaptureDropzone({
  label,
  description = 'A photo of the receipt or a PDF. It stays attached to this entry so you can prove it later.',
  accept = 'image/*,application/pdf',
  multiple = false,
  files = [],
  onFilesSelected,
  onRemove,
  disabled,
  disabledReason,
  readOnly,
  loading,
  error,
  className,
}: CaptureDropzoneProps) {
  const baseId = React.useId();
  const labelId = `${baseId}-capture-label`;
  const descriptionId = `${baseId}-capture-description`;
  const errorId = `${baseId}-capture-error`;
  const readOnlyId = `${baseId}-capture-readonly`;
  const disabledId = `${baseId}-capture-disabled`;

  const { isDisabled, isReadOnly, isInert } = resolveInteractivity({ disabled, readOnly, loading });
  const [dragActive, setDragActive] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const cameraInputRef = React.useRef<HTMLInputElement>(null);

  function handleFiles(list: FileList | null) {
    if (isInert || !list || list.length === 0) return;
    onFilesSelected(Array.from(list));
  }

  const describedBy =
    [
      descriptionId,
      error ? errorId : null,
      isReadOnly ? readOnlyId : null,
      isDisabled && disabledReason ? disabledId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <section
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      aria-busy={loading || undefined}
      className={cn('flex flex-col gap-3', containerQueryRoot, className)}
    >
      <div>
        <h3 id={labelId} className="text-sm font-medium text-foreground">
          {label}
        </h3>
        <p id={descriptionId} className="mt-1 text-xs text-muted-foreground">
          {description}
        </p>
      </div>

      {/*
        READ-ONLY: the capture surface is absent entirely. Not a dimmed
        dropzone — no dropzone. What a Viewer needs is the proof itself,
        which is rendered below at full contrast.
      */}
      {!isReadOnly && (
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            if (!isInert) setDragActive(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!isInert) setDragActive(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setDragActive(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragActive(false);
            handleFiles(event.dataTransfer?.files ?? null);
          }}
          data-drag-active={dragActive || undefined}
          className={cn(
            'flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center',
            stateChange,
            dragActive && !isInert ? 'border-brand-accent bg-accent' : 'border-border',
            error && 'border-destructive',
            isDisabled && 'pointer-events-none opacity-50',
          )}
        >
          <Upload className="h-5 w-5 text-muted-foreground" aria-hidden="true" />

          {/*
            §11.3 for the not-yet-attached case: icon, plain-language title,
            what will appear here, and the actions. Never a bare "No file".
          */}
          <div>
            <p className="text-sm font-medium text-foreground">
              {files.length === 0 ? 'No proof attached yet' : 'Attach more proof'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Drop a file here, choose one, or photograph it.
            </p>
          </div>

          {/*
            Narrow container: the two buttons stack full-width and stay 44px
            tall. Wide: they sit side by side. The component's own width
            decides, because this dropzone appears both inside a 560px form
            column and inside a narrow mobile sheet (§5).
          */}
          <div className="flex w-full flex-col gap-2 [@container_(min-width:26rem)]:w-auto [@container_(min-width:26rem)]:flex-row">
            <Button
              type="button"
              variant="outline"
              disabled={isInert}
              onClick={() => fileInputRef.current?.click()}
              className={cn('w-full [@container_(min-width:26rem)]:w-auto', microFeedback)}
            >
              <Paperclip className="mr-2 h-4 w-4" aria-hidden="true" />
              Choose a file
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={isInert}
              onClick={() => cameraInputRef.current?.click()}
              className={cn('w-full [@container_(min-width:26rem)]:w-auto', microFeedback)}
            >
              <Camera className="mr-2 h-4 w-4" aria-hidden="true" />
              Take a photo
            </Button>
          </div>

          {/*
            The real inputs. `sr-only` rather than `display: none` so they
            keep their native semantics and stay reachable to assistive tech
            and to tests, which is how a file control is supposed to work.
          */}
          <input
            ref={fileInputRef}
            type="file"
            accept={accept}
            multiple={multiple}
            disabled={isInert}
            aria-label={`${label} — choose a file`}
            className={cn('sr-only', focusRing)}
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept={accept}
            // The phone-first path (§15, UX-09). Ignored on desktop, which
            // is why the button beside it is never hidden.
            capture="environment"
            disabled={isInert}
            aria-label={`${label} — take a photo`}
            className={cn('sr-only', focusRing)}
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
      )}

      {/*
        §11.3, the read-only branch. Without the dropzone there is nothing on
        screen to explain the absence, and a Viewer must be able to tell
        "no receipt was attached" apart from "the receipt failed to load".
      */}
      {isReadOnly && files.length === 0 && (
        <EmptyNote
          icon={Paperclip}
          title="No proof attached to this entry"
          description="If someone attaches a receipt or a bill to it, it will be listed here."
        />
      )}

      {files.length > 0 && (
        <ul aria-label={`${label} — attached`} className="flex flex-col gap-2">
          {files.map((file) => (
            <li
              key={file.id}
              className={cn(
                'flex items-center gap-3 rounded-md border border-border px-3 py-2',
                // Full contrast in read-only. The proof is the point.
                file.status === 'failed' && 'border-destructive',
              )}
            >
              {file.status === 'uploading' ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}

              <div className="min-w-0 flex-1">
                {file.onOpen ? (
                  <button
                    type="button"
                    onClick={file.onOpen}
                    className={cn(
                      'block min-h-11 max-w-full truncate rounded-sm text-left text-sm text-foreground',
                      'underline-offset-4 hover:underline focus-visible:underline',
                      focusRing,
                    )}
                  >
                    {file.name}
                  </button>
                ) : (
                  <p className="truncate text-sm text-foreground">{file.name}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {/* The status WORD, never a colour or icon alone (A-03/D6). */}
                  {file.status === 'uploading'
                    ? 'Uploading…'
                    : file.status === 'failed'
                      ? (file.errorText ?? "Couldn't attach this. Try again.")
                      : 'Attached'}
                  {file.sizeLabel ? ` · ${file.sizeLabel}` : ''}
                </p>
              </div>

              {/* Removing proof is an edit — absent for a Viewer, dimmed
                  when it is simply not the moment. */}
              {onRemove && !isReadOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isInert}
                  onClick={() => onRemove(file.id)}
                  className="shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  {/* A-02: an icon-only control always carries its name. */}
                  <span className="sr-only">Remove {file.name}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {isDisabled && disabledReason && (
        <ControlMessage id={disabledId} tone="hint" word="Not right now">
          {disabledReason}
        </ControlMessage>
      )}
      {isReadOnly && !error && (
        <ControlMessage id={readOnlyId} tone="readOnly">
          You can open the proof attached to this entry. Adding or replacing it is an editor&apos;s
          job.
        </ControlMessage>
      )}
      {error && (
        <ControlMessage id={errorId} tone="error">
          {error}
        </ControlMessage>
      )}
    </section>
  );
}
