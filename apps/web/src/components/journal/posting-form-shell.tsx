import type { FormEvent, ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
import { CaptureDropzone, type CapturedFile } from '@/components/ui/capture-dropzone.js';
import { FirstRunExplanation, useIsSimpleMode } from '@/components/learning';
import { ApiError } from '@/api';

/**
 * **Action Form Shell** — Document 8 §6.3.
 *
 * One guided form per business action: the Card, the fields, the backend's
 * own rejection, and the two slots §6.3 names as the difference between this
 * and a bare posting form.
 *
 *   1. **First-run slot.** The first time someone records an action that
 *      involves a concept they have not met, one inline panel explains it,
 *      once, where the thing is happening (§14, D5). It is never a modal and
 *      never a tour: everything behind it stays usable, and it disappears for
 *      good after the first render. Pass `firstRunNote` and
 *      `FirstRunExplanation` does the rest — including deciding that this
 *      reader has already seen it, in which case nothing renders at all.
 *
 *   2. **Proof slot.** Attaching the receipt at the moment of capture, not
 *      later from a desk (§15: the Record flow is phone-first). Pass `proof`
 *      and `CaptureDropzone` renders with drag, a file picker and a camera
 *      button, none of them hover-only (A-05).
 *
 * Both slots are optional and both are absent from the DOM when unused, so a
 * form that has nothing to explain and nothing to attach renders exactly what
 * it rendered before.
 *
 * ── What this shell still refuses to do ────────────────────────────────────
 *
 * F-11: no form performs or displays business validation of its own. A
 * field-shape hint (an `<input pattern>`) is a UI affordance, never a
 * substitute for the backend's actual answer, which is what `error` always
 * renders here — inline, in `--destructive`, never as a toast (F-04).
 */

/** Everything the proof slot needs. Omit and no dropzone renders. */
export interface PostingFormProof {
  /** Visible heading and accessible name — "Attach the receipt". */
  label?: string;
  description?: string;
  files?: CapturedFile[];
  onFilesSelected: (files: File[]) => void;
  onRemove?: (id: string) => void;
  /** The backend's plain-language reason an attachment failed. */
  error?: string;
  /** "Not right now" — a locked period, an entry awaiting approval. */
  disabled?: boolean;
  disabledReason?: string;
}

export interface PostingFormShellProps {
  title: string;
  description: string;
  error?: unknown;
  isSubmitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  /**
   * Overrides the submit label. Left unset, the shell writes it in the
   * reader's own vocabulary — "post" is a Tier 1 term (§13.3) and this is the
   * most-pressed button in the Record flow, so a fixed "Post entry" would
   * break V-01 on every posting screen at once.
   */
  submitLabel?: string;
  /**
   * Holds Submit closed for a reason the form has already put on screen.
   *
   * This is NOT a validation hook and F-11 still holds — no form decides
   * whether an entry is acceptable. It exists for the one case where the
   * button would otherwise promise something the reader can see is not
   * true: the manual multi-line entry, whose running total shows the two
   * sides disagreeing while Submit sits there inviting a round trip whose
   * only possible answer is the refusal already displayed. Any form using
   * it must state the condition in its own body copy, so a disabled button
   * is never a mystery (F-05).
   *
   * Left undefined by the eight fixed-shape forms, which have nothing they
   * can honestly judge before the backend answers.
   */
  submitDisabled?: boolean;
  /** §6.3 first-run slot — a key from `components/learning/first-run-content.ts`. */
  firstRunNote?: string;
  /** §6.3 proof-capture slot. */
  proof?: PostingFormProof;
  children: ReactNode;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'The backend rejected this entry.';
}

export function PostingFormShell({
  title,
  description,
  error,
  isSubmitting,
  onSubmit,
  onCancel,
  submitLabel,
  submitDisabled = false,
  firstRunNote,
  proof,
  children,
}: PostingFormShellProps) {
  const isSimple = useIsSimpleMode();
  // Two whole labels, not one label with a word swapped in (§13.3).
  const submit = submitLabel ?? (isSimple ? 'Record this' : 'Post entry');
  const busy = isSimple ? 'Recording…' : 'Posting…';

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate={false}>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Above the fields: it explains what the reader is about to do,
              so it is worthless underneath them. */}
          {firstRunNote && <FirstRunExplanation note={firstRunNote} />}
          {children}
          {proof && (
            <CaptureDropzone
              label={proof.label ?? 'Attach the receipt'}
              description={proof.description}
              files={proof.files ?? []}
              onFilesSelected={proof.onFilesSelected}
              onRemove={proof.onRemove}
              error={proof.error}
              // The whole form is inert while it is submitting; a file
              // arriving mid-post would have nothing to attach itself to.
              disabled={proof.disabled || isSubmitting}
              disabledReason={proof.disabledReason}
            />
          )}
          {error !== undefined && error !== null && (
            <Alert variant="destructive">
              <AlertTitle>
                {isSimple ? "Couldn't record this" : "Couldn't post this entry"}
              </AlertTitle>
              <AlertDescription>{describeError(error)}</AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="gap-2">
          <Button type="submit" disabled={isSubmitting || submitDisabled}>
            {isSubmitting ? busy : submit}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
