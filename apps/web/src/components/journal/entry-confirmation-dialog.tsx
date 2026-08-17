import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog.js';
import { EntryConfirmation } from './entry-confirmation.js';

/**
 * The same confirmation, for the register dialogs — recording an office
 * expense, adding money, taking a client's payment. Those flows never
 * navigated anywhere, so their founder previously got a toast saying a
 * reference number "was recorded" and nothing about what it meant.
 *
 * The dialog owns nothing but the frame: `EntryConfirmation` still does
 * all the reading and all the wording, so a change to the copy lands in
 * both the page and the dialog at once.
 */

export interface EntryConfirmationDialogProps {
  /** The posted entry to explain. Null closes the dialog. */
  entryId: string | null;
  onClose: () => void;
}

export function EntryConfirmationDialog({ entryId, onClose }: EntryConfirmationDialogProps) {
  return (
    <Dialog open={entryId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          {/* Required on every modal (Design System §Modals); kept as the
              plain fact of what just happened, since the headline inside
              carries the detail. */}
          <DialogTitle>That's saved</DialogTitle>
        </DialogHeader>
        {entryId && (
          <EntryConfirmation
            entryId={entryId}
            onDone={onClose}
            doneLabel="Close"
            className="border-0 shadow-none"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
