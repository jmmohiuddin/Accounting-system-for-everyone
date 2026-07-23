import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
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
import { AccountSelect } from '@/components/journal/account-select.js';
import { useCreateBill } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

interface LineDraft {
  description: string;
  amount: string;
}

export interface CreateBillDialogProps {
  vendorId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The internal BILL-YYYY-NNNNNN number is assigned server-side (Trigger
 * 9) — this form never asks for it. Unlike Client Due's Invoice, there is
 * no fixed payment term: dueDate is mandatory and founder-supplied here
 * (founder decision 2026-07-23: "Do not assume a default payment term").
 * No VAT field exists anywhere on a bill. */
export function CreateBillDialog({ vendorId, open, onOpenChange }: CreateBillDialogProps) {
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [vendorReferenceNumber, setVendorReferenceNumber] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ description: '', amount: '' }]);
  const mutation = useCreateBill();
  const notify = useNotify();

  function reset() {
    setCategoryAccountCode('');
    setDueDate('');
    setVendorReferenceNumber('');
    setLines([{ description: '', amount: '' }]);
    mutation.reset();
  }

  function updateLine(index: number, field: keyof LineDraft, value: string) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, [field]: value } : line)));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        vendorId,
        categoryAccountCode,
        dueDate,
        vendorReferenceNumber: vendorReferenceNumber || undefined,
        lines,
      },
      {
        onSuccess: (bill) => {
          notify.notifySuccess('Bill created', `${bill.billNumber} is ready.`);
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
            <DialogTitle>New Bill</DialogTitle>
            <DialogDescription>
              The internal bill number is assigned automatically. There's no fixed payment term —
              pick the actual due date on the vendor's bill.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="bill-category-account">Expense category</Label>
              <AccountSelect
                id="bill-category-account"
                type="EXPENSE"
                value={categoryAccountCode}
                onChange={setCategoryAccountCode}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bill-due-date">Due date</Label>
              <Input
                id="bill-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bill-vendor-reference">Vendor's own invoice/reference number</Label>
              <Input
                id="bill-vendor-reference"
                value={vendorReferenceNumber}
                onChange={(e) => setVendorReferenceNumber(e.target.value)}
                placeholder="Optional — exactly as printed on their bill"
              />
            </div>

            <div className="space-y-2">
              <Label>Lines</Label>
              {lines.map((line, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    aria-label={`Line ${index + 1} description`}
                    value={line.description}
                    onChange={(e) => updateLine(index, 'description', e.target.value)}
                    placeholder="Description"
                    required
                    className="flex-1"
                  />
                  <Input
                    aria-label={`Line ${index + 1} amount`}
                    inputMode="decimal"
                    pattern={AMOUNT_PATTERN}
                    placeholder="0.00"
                    value={line.amount}
                    onChange={(e) => updateLine(index, 'amount', e.target.value)}
                    required
                    className="w-28"
                  />
                  {lines.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove line ${index + 1}`}
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLines((prev) => [...prev, { description: '', amount: '' }])}
              >
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Add line
              </Button>
            </div>

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this bill</AlertTitle>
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
              {mutation.isPending ? 'Creating…' : 'Create Bill'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
