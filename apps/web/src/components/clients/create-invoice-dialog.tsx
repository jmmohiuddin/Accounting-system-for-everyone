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
import { useCreateInvoice } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

interface LineDraft {
  description: string;
  quantity: string;
  unitPrice: string;
  amount: string;
}

function computeAmount(quantity: string, unitPrice: string): string | null {
  const q = Number(quantity);
  const p = Number(unitPrice);
  if (!quantity || !unitPrice || Number.isNaN(q) || Number.isNaN(p)) return null;
  return (q * p).toFixed(2);
}

export interface CreateInvoiceDialogProps {
  clientId: string;
  dealId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** BR-05 numbering and BR-10 due date are assigned server-side — this
 * form never asks for either. VAT is a flat 5%, computed server-side too
 * (BR-15/RV-08); this form only collects whether the invoice is exempt
 * and, if so, the mandatory reason. */
export function CreateInvoiceDialog({
  clientId,
  dealId,
  open,
  onOpenChange,
}: CreateInvoiceDialogProps) {
  const [revenueAccountCode, setRevenueAccountCode] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    { description: '', quantity: '', unitPrice: '', amount: '' },
  ]);
  const [vatExempt, setVatExempt] = useState(false);
  const [vatExemptReason, setVatExemptReason] = useState('');
  const mutation = useCreateInvoice();
  const notify = useNotify();

  function reset() {
    setRevenueAccountCode('');
    setLines([{ description: '', quantity: '', unitPrice: '', amount: '' }]);
    setVatExempt(false);
    setVatExemptReason('');
    mutation.reset();
  }

  function updateLine(index: number, field: keyof LineDraft, value: string) {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const updated = { ...line, [field]: value };
        // Qty * Unit Price auto-fills Amount whenever both are present —
        // never the other way around, so a plain (non-itemized) line still
        // works exactly as before.
        if (field === 'quantity' || field === 'unitPrice') {
          const computed = computeAmount(
            field === 'quantity' ? value : updated.quantity,
            field === 'unitPrice' ? value : updated.unitPrice,
          );
          if (computed) updated.amount = computed;
        }
        return updated;
      }),
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        clientId,
        dealId,
        revenueAccountCode,
        vatExempt,
        vatExemptReason: vatExempt ? vatExemptReason : undefined,
        lines: lines.map((line) => ({
          description: line.description,
          amount: line.amount,
          quantity: line.quantity || undefined,
          unitPrice: line.unitPrice || undefined,
        })),
      },
      {
        onSuccess: (invoice) => {
          notify.notifySuccess('Invoice created', `${invoice.invoiceNumber} is ready.`);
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
            <DialogTitle>New Invoice</DialogTitle>
            <DialogDescription>
              Due 15 days from issue (BR-10). The invoice number is assigned automatically (BR-05).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="invoice-revenue-account">Revenue category</Label>
              <AccountSelect
                id="invoice-revenue-account"
                type="REVENUE"
                value={revenueAccountCode}
                onChange={setRevenueAccountCode}
                required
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
                    aria-label={`Line ${index + 1} quantity`}
                    inputMode="decimal"
                    placeholder="Qty"
                    value={line.quantity}
                    onChange={(e) => updateLine(index, 'quantity', e.target.value)}
                    className="w-16"
                  />
                  <Input
                    aria-label={`Line ${index + 1} unit price`}
                    inputMode="decimal"
                    pattern={AMOUNT_PATTERN}
                    placeholder="Unit"
                    value={line.unitPrice}
                    onChange={(e) => updateLine(index, 'unitPrice', e.target.value)}
                    className="w-24"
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
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { description: '', quantity: '', unitPrice: '', amount: '' },
                  ])
                }
              >
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Add line
              </Button>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-input"
                  checked={vatExempt}
                  onChange={(e) => setVatExempt(e.target.checked)}
                />
                VAT exempt (BR-15)
              </label>
              {vatExempt && (
                <Input
                  aria-label="VAT exemption reason"
                  value={vatExemptReason}
                  onChange={(e) => setVatExemptReason(e.target.value)}
                  placeholder="Reason (required)"
                  required
                />
              )}
              {!vatExempt && (
                <p className="text-xs text-muted-foreground">
                  A flat 5% VAT is added automatically.
                </p>
              )}
            </div>

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this invoice</AlertTitle>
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
              {mutation.isPending ? 'Creating…' : 'Create Invoice'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
