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
import { useCreateVendor } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

export interface CreateVendorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateVendorDialog({ open, onOpenChange }: CreateVendorDialogProps) {
  const [name, setName] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const mutation = useCreateVendor();
  const notify = useNotify();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { name, contactInfo: contactInfo || undefined },
      {
        onSuccess: (vendor) => {
          notify.notifySuccess('Vendor created', `"${vendor.name}" is ready to bill.`);
          setName('');
          setContactInfo('');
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
            <DialogTitle>New Vendor</DialogTitle>
            <DialogDescription>
              Add a vendor so you can start recording bills from them.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-vendor-name">Name</Label>
              <Input
                id="new-vendor-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Acme Supplies"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-vendor-contact">Contact info</Label>
              <Input
                id="new-vendor-contact"
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder="Optional — email, phone, address"
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this vendor</AlertTitle>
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
              {mutation.isPending ? 'Creating…' : 'Create Vendor'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
