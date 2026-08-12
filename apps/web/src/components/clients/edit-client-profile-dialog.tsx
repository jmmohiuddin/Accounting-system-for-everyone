import { useEffect, useState, type FormEvent } from 'react';
import type { ClientDto } from '@nfos/shared';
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
import { Textarea } from '@/components/ui/textarea.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { useUpdateClient } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

export interface EditClientProfileDialogProps {
  client: ClientDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Client profile expansion (founder decision 2026-08-09) — a simple
 * business client profile, not a CRM. */
export function EditClientProfileDialog({
  client,
  open,
  onOpenChange,
}: EditClientProfileDialogProps) {
  const [name, setName] = useState(client.name);
  const [companyName, setCompanyName] = useState(client.companyName ?? '');
  const [phone, setPhone] = useState(client.phone ?? '');
  const [email, setEmail] = useState(client.email ?? '');
  const [address, setAddress] = useState(client.address ?? '');
  const [notes, setNotes] = useState(client.notes ?? '');
  const mutation = useUpdateClient();
  const notify = useNotify();

  // Re-sync the form whenever a different client's dialog opens.
  useEffect(() => {
    setName(client.name);
    setCompanyName(client.companyName ?? '');
    setPhone(client.phone ?? '');
    setEmail(client.email ?? '');
    setAddress(client.address ?? '');
    setNotes(client.notes ?? '');
  }, [client]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        id: client.id,
        input: {
          name,
          companyName: companyName || undefined,
          phone: phone || undefined,
          email: email || undefined,
          address: address || undefined,
          notes: notes || undefined,
        },
      },
      {
        onSuccess: () => {
          notify.notifySuccess('Profile updated', `${name}'s profile is up to date.`);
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
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Edit Client Profile</DialogTitle>
            <DialogDescription>Update {client.name}'s contact details.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-name">Name</Label>
              <Input
                id="edit-client-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-company">Company name</Label>
              <Input
                id="edit-client-company"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-client-phone">Phone</Label>
                <Input
                  id="edit-client-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-client-email">Email</Label>
                <Input
                  id="edit-client-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-address">Address</Label>
              <Textarea
                id="edit-client-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                rows={2}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-notes">Notes</Label>
              <Textarea
                id="edit-client-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't update this profile</AlertTitle>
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
