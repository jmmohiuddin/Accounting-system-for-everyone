import * as React from 'react';
import { Button } from '@/components/ui/button';
import { ControlMessage } from '@/components/ui/control-message';
import type { ControlStateProps } from '@/components/ui/component-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * The single confirmation pattern for every gated action in the app —
 * Architecture BR-07's "both founders' confirmation" actions (period lock,
 * restore, Formal Equity Adjustment, Founder Loan, archiving a record with
 * history) all render through this component, never a bespoke per-screen
 * confirm modal. Built on Dialog (dialog.tsx), never a separate modal
 * implementation.
 *
 * ── Why `error` had to live here (§11.2, F-04) ──────────────────────────
 *
 * The action a confirm dialog confirms is exactly the kind that fails: a
 * period lock the backend refuses, a restore that collides. With no `error`
 * prop, every caller's only remaining option was a toast — and a toast is a
 * message the user cannot re-read, fired at the moment they most need to
 * read it, while the dialog that caused it either vanishes or sits there
 * looking unchanged. The failure is rendered in the dialog, in place, and
 * the dialog stays open so the user can act on what it says.
 *
 * ── And why `readOnly` (§6.4) ───────────────────────────────────────────
 *
 * A Viewer can legitimately be shown what an action WOULD do — that is the
 * whole point of a confirmation's description — without being offered the
 * button. Read-only keeps the title and the description at full contrast
 * and removes the confirm action rather than dimming it, because a dimmed
 * "Lock the period" reads as "you nearly can", which for a Viewer is a
 * promise the product will never keep.
 */
export interface ConfirmDialogProps extends ControlStateProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  /**
   * Shown in place of the confirm action when `readOnly`. Plain language,
   * and it must say why — "Viewing only" with no reason is a dead end.
   */
  readOnlyNote?: string;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  loading = false,
  error,
  readOnly = false,
  disabled = false,
  readOnlyNote = 'This is what would happen. Making it happen is an editor’s action.',
}: ConfirmDialogProps) {
  const baseId = React.useId();
  const errorId = `${baseId}-confirm-error`;
  const readOnlyId = `${baseId}-confirm-readonly`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {/* Never a toast (§11.2/F-04): this is content the user reads and
            acts on, and the dialog stays open around it. */}
        {error && (
          <ControlMessage id={errorId} tone="error">
            {error}
          </ControlMessage>
        )}

        {readOnly && !error && (
          <ControlMessage id={readOnlyId} tone="readOnly">
            {readOnlyNote}
          </ControlMessage>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {/* A Viewer's only remaining action is to leave, and "Cancel"
                implies they were part-way through doing something. */}
            {readOnly ? 'Close' : cancelLabel}
          </Button>
          {/* Removed, not dimmed — a disabled confirm reads as "you nearly
              can", which for a Viewer is never true. */}
          {!readOnly && (
            <Button
              variant={destructive ? 'destructive' : 'default'}
              onClick={onConfirm}
              loading={loading}
              disabled={disabled}
              aria-describedby={error ? errorId : undefined}
            >
              {confirmLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
