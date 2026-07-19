import { useEffect, useState, type FormEvent } from 'react';
import type { TagDto } from '@nfos/shared';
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
import { useRenameTag } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

export interface RenameTagDialogProps {
  tag: TagDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Renaming a tag never touches any existing entity_tags attachment --
 * the tag's own id is unchanged, so every entity that already carries
 * this tag keeps carrying it, now under the new name. */
export function RenameTagDialog({ tag, open, onOpenChange }: RenameTagDialogProps) {
  const [name, setName] = useState(tag.name);
  const mutation = useRenameTag();
  const notify = useNotify();

  useEffect(() => {
    if (open) setName(tag.name);
  }, [open, tag.name]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { id: tag.id, name },
      {
        onSuccess: (renamed) => {
          notify.notifySuccess('Renamed', `Now called "${renamed.name}".`);
          mutation.reset();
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
        if (!next) mutation.reset();
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Rename Tag</DialogTitle>
            <DialogDescription>
              Every entity already tagged "{tag.name}" keeps that tag — only the name changes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="rename-tag-name">Name</Label>
              <Input
                id="rename-tag-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't rename this tag</AlertTitle>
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
              {mutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
