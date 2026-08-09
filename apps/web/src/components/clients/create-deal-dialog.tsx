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
import { Textarea } from '@/components/ui/textarea.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { useCreateDeal } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface CreateDealDialogProps {
  clientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** A Deal is the business agreement/project — the container every future
 * Invoice for this Client belongs to (founder decision 2026-08-09: "One
 * Client -> Many Deals -> Many Invoices"). */
export function CreateDealDialog({ clientId, open, onOpenChange }: CreateDealDialogProps) {
  const [title, setTitle] = useState('');
  const [totalValue, setTotalValue] = useState('');
  const [description, setDescription] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [deliverables, setDeliverables] = useState('');
  const mutation = useCreateDeal();
  const notify = useNotify();

  function reset() {
    setTitle('');
    setTotalValue('');
    setDescription('');
    setExpectedDeliveryDate('');
    setPaymentTerms('');
    setDeliverables('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        clientId,
        title,
        totalValue,
        description: description || undefined,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        paymentTerms: paymentTerms || undefined,
        deliverables: deliverables || undefined,
      },
      {
        onSuccess: (deal) => {
          notify.notifySuccess('Deal created', `"${deal.title}" is ready to invoice.`);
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
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>New Deal</DialogTitle>
            <DialogDescription>
              The project or agreement this client's invoices will belong to.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="deal-title">Title</Label>
              <Input
                id="deal-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Website Rebuild"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deal-total-value">Total contract value</Label>
              <Input
                id="deal-total-value"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={totalValue}
                onChange={(e) => setTotalValue(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deal-description">Description</Label>
              <Textarea
                id="deal-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional"
                rows={2}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deal-delivery-date">Expected delivery</Label>
              <Input
                id="deal-delivery-date"
                type="date"
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deal-payment-terms">Payment terms</Label>
              <Input
                id="deal-payment-terms"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                placeholder="Optional — e.g. 50% upfront, 50% on delivery"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deal-deliverables">Deliverables</Label>
              <Textarea
                id="deal-deliverables"
                value={deliverables}
                onChange={(e) => setDeliverables(e.target.value)}
                placeholder="Optional — what's being delivered"
                rows={3}
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this deal</AlertTitle>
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
              {mutation.isPending ? 'Creating…' : 'Create Deal'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
