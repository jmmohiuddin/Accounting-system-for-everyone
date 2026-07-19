import { useState, type FormEvent } from 'react';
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
import { useCreateTag } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

export interface CreateTagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Every field here is collected, not validated -- the backend's own
 * CreateTagSchema (name required, 1-100 chars, unique) is the only
 * authority; a rejected create (e.g. a duplicate name) renders its exact
 * message below. */
export function CreateTagDialog({ open, onOpenChange }: CreateTagDialogProps) {
  const [name, setName] = useState('');
  const mutation = useCreateTag();
  const notify = useNotify();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(name, {
      onSuccess: (tag) => {
        notify.notifySuccess('Tag created', `"${tag.name}" is ready to use.`);
        setName('');
        mutation.reset();
        onOpenChange(false);
      },
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) mutation.reset();
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>New Tag</DialogTitle>
            <DialogDescription>
              Free-form, founder-defined — distinct from the mandatory accounting Category. Used to
              search and filter across the Timeline, Reports, and (once built) the Documents Vault.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-tag-name">Name</Label>
              <Input
                id="new-tag-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Marketing"
                maxLength={100}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this tag</AlertTitle>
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
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Creating…' : 'Create Tag'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
